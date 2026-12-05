/**
 * D4DA Release Workbench — Clean Single-Task Orchestrator.
 * Focused landing call form -> verifiable receipt card -> collapsed chart & provenance drawer.
 */

import { DiagnosticsLog } from '../../vanilla/core/diagnostics';
import { formatFailure } from '../../vanilla/core/failure';
import { el, setChildren } from '../../vanilla/dom/dom';
import { batch, effect, Scope, signal } from '../../vanilla/dom/lifecycle';
import { createActionButton, createNoticeBar } from '../../vanilla/ui/controls';
import { createPageSurface, createSectionHeading } from '../../vanilla/ui/surfaces';
import { navigateRoute } from '../../lib/route-navigation';
import { canonicalReleaseCutoff } from './eia-calendar';
import {
  EIA_SPECIMEN_VINTAGES,
  loadEiaContextSpine,
  loadSavedVintages,
  loadServerVintages,
  nextUpcomingEiaRelease,
  saveCustomVintage,
  triggerServerEiaCapture,
} from './eia-vintages';
import {
  fetchAndVerifyReceipt,
  findLocalCallById,
  loadLocalCalls,
  submitPreReleaseCall,
} from './receipts';
import type { BlinkMode } from './ReleaseChart';
import type {
  FirstPrintScore,
  RangeWindow,
  StoredCallRecord,
  VintageDiff,
  VintageSnapshot,
} from './types';
import { readReleaseUrlState, writeReleaseUrlState } from './url-state';
import { diffVintages, parseLiveEiaWngsr, resolveFirstObserved, scoreForecastAgainstFirstPrint } from './vintage';
import { createCallFormPanel, type CallDraft } from './views/CallFormPanel';
import { createChartPanel } from './views/ChartPanel';
import { formatSignedBcf } from './views/format';
import { createProvenanceDrawer } from './views/ProvenanceDrawer';
import { createReceiptCard } from './views/ReceiptCard';
import { createRevisionsTable } from './views/RevisionsTable';

function mergeVintageLists(
  base: readonly VintageSnapshot[],
  extras: readonly VintageSnapshot[],
): VintageSnapshot[] {
  const byId = new Map<string, VintageSnapshot>();
  for (const item of base) byId.set(item.id, item);
  for (const item of extras) byId.set(item.id, item);
  return [...byId.values()].sort((a, b) => a.releaseInstant.localeCompare(b.releaseInstant));
}

export function mountReleaseApp(container: HTMLElement): () => void {
  const scope = new Scope();
  const diagnostics = new DiagnosticsLog(120);
  const urlInit = readReleaseUrlState();

  const initialVintages = mergeVintageLists(EIA_SPECIMEN_VINTAGES, loadSavedVintages());
  const vintagesSig = signal<VintageSnapshot[]>(initialVintages);
  const contextSpineSig = signal<VintageSnapshot | null>(null);
  const serverArchiveMetaSig = signal<{ backend: string; count: number }>({
    backend: 'checking',
    count: 0,
  });

  const defaultNowId =
    initialVintages.find((v) => v.id === urlInit.releaseId)?.id ??
    initialVintages[initialVintages.length - 1]!.id;
  const fallbackCompareIdx = Math.max(0, initialVintages.length - 4);
  const defaultCompareId =
    initialVintages.find((v) => v.id === urlInit.compareId)?.id ??
    initialVintages[fallbackCompareIdx]!.id;

  const nowIdSig = signal<string>(defaultNowId);
  const compareIdSig = signal<string>(defaultCompareId);
  const rangeSig = signal<RangeWindow>(urlInit.range);
  const blinkModeSig = signal<BlinkMode>('now');
  const autoBlinkSig = signal<boolean>(false);
  const pinnedWeekSig = signal<string | null>(null);
  const refreshBusySig = signal<boolean>(false);
  const lockBusySig = signal<boolean>(false);

  const localInitialCall = urlInit.callId ? findLocalCallById(urlInit.callId) : null;
  const needsRemoteVerify = Boolean(
    urlInit.callId &&
      !localInitialCall &&
      !urlInit.callId.startsWith('local-') &&
      !urlInit.callId.startsWith('specimen-'),
  );
  const activeCallSig = signal<StoredCallRecord | null>(localInitialCall);
  const loadingCallSig = signal<boolean>(needsRemoteVerify);
  const latestLocalSig = signal<StoredCallRecord | null>(loadLocalCalls().at(-1) ?? null);

  let pendingUrlCallId = urlInit.callId;
  let userPinnedEditions = Boolean(urlInit.releaseId || urlInit.compareId);
  let serverVintagesCache: VintageSnapshot[] = [];
  const schedule = nextUpcomingEiaRelease();

  function getActiveState() {
    const list = vintagesSig.get();
    const nowVintage =
      list.find((v) => v.id === nowIdSig.get()) ?? list[list.length - 1]!;
    const thenVintage =
      list.find((v) => v.id === compareIdSig.get()) ?? list[0]!;
    const diff: VintageDiff = diffVintages(thenVintage, nowVintage);
    const call = activeCallSig.get();
    const score: FirstPrintScore | null = call
      ? scoreForecastAgainstFirstPrint(serverVintagesCache, call)
      : null;
    const firstObserved = call && !score && call.proofTier !== 'specimen'
      ? resolveFirstObserved(serverVintagesCache, call.payload.targetWeek)
      : null;
    return { list, nowVintage, thenVintage, diff, call, score, firstObserved };
  }

  const noticeBar = createNoticeBar();
  const heroHeading = createSectionHeading({
    eyebrow: 'EIA WEEKLY NATURAL GAS STORAGE',
    title: `Prints ${schedule.displayEt}`,
    description: 'Lock your expected change before release, then reopen the link after to check first print and revisions.',
  });

  async function handleRefreshEia(): Promise<void> {
    if (refreshBusySig.get()) return;
    refreshBusySig.set(true);
    const started = performance.now();
    try {
      const serverCapture = await triggerServerEiaCapture();
      let captured: VintageSnapshot;
      if (serverCapture) {
        captured = serverCapture.vintage;
        serverVintagesCache = mergeVintageLists(serverVintagesCache, [captured]);
        serverArchiveMetaSig.update((m) => ({
          backend: m.backend,
          count: m.count + (serverCapture.captured ? 1 : 0),
        }));
      } else {
        const response = await fetch('/api/room-sources/eia-storage', { cache: 'no-store' });
        if (!response.ok) {
          throw new Error(`HTTP ${response.status} from /api/room-sources/eia-storage`);
        }
        const bytes = new Uint8Array(await response.arrayBuffer());
        captured = await parseLiveEiaWngsr(bytes, {
          sourceUrl:
            response.headers.get('X-D4DA-Source-URL') ?? 'https://ir.eia.gov/ngs/wngsr.json',
          fetchedAt:
            response.headers.get('X-D4DA-Source-Fetched-At') ?? new Date().toISOString(),
          origin: 'live-capture',
          kind: 'captured-live',
        });
      }

      saveCustomVintage(captured);
      batch(() => {
        vintagesSig.update((prev) => mergeVintageLists(prev, [captured]));
        compareIdSig.set(nowIdSig.get());
        nowIdSig.set(captured.id);
      });
      diagnostics.record('source-refresh', `Captured ${captured.id}`, performance.now() - started);
      noticeBar.show(
        `Captured live EIA edition ${captured.releaseDate}.`,
        'success',
      );
    } catch (err) {
      noticeBar.show(
        `Could not capture live EIA release: ${err instanceof Error ? err.message : String(err)}.`,
        'warning',
      );
    } finally {
      refreshBusySig.set(false);
    }
  }

  async function handleSubmitServerReceipt(draft: CallDraft): Promise<void> {
    if (lockBusySig.get()) return;
    callFormPanel.setError(null);
    lockBusySig.set(true);
    const started = performance.now();
    try {
      const stored = await submitPreReleaseCall(draft);
      pendingUrlCallId = stored.id;
      batch(() => {
        activeCallSig.set(stored);
        latestLocalSig.set(stored);
      });
      diagnostics.record('receipt-submit', `Receipt ${stored.id}`, performance.now() - started);
      noticeBar.show(
        'Call locked with server timestamp. Copy the permanent link below to reopen later.',
        'success',
      );
    } catch (err) {
      callFormPanel.setError(formatFailure(err));
    } finally {
      lockBusySig.set(false);
    }
  }

  const initialState = getActiveState();
  const callFormPanel = createCallFormPanel({
    schedule,
    onSubmitServer: (draft) => void handleSubmitServerReceipt(draft),
  });

  const receiptCard = createReceiptCard({
    scope,
    getShareUrl: () => window.location.href,
    onNewCall: () => {
      pendingUrlCallId = null;
      noticeBar.clear();
      batch(() => {
        loadingCallSig.set(false);
        activeCallSig.set(null);
      });
    },
  });

  const primarySlotEl = el('div', { className: 'd4-release-primary-slot' });

  const savedCallTextEl = el('span', { className: 'd4-release-saved-bar__text' });
  const savedCallOpenBtn = createActionButton({
    label: 'View receipt',
    variant: 'ghost',
    size: 'sm',
    onClick: () => {
      const saved = latestLocalSig.get();
      if (saved) activeCallSig.set(saved);
    },
  });
  const savedCallBarEl = el(
    'div',
    { className: 'd4-release-saved-bar', attrs: { hidden: true } },
    savedCallTextEl,
    savedCallOpenBtn,
  );

  const chartPanel = createChartPanel({
    scope,
    diagnostics,
    initialState: {
      vintages: initialState.list,
      nowVintage: initialState.nowVintage,
      thenVintage: initialState.thenVintage,
      contextSpine: null,
      diff: initialState.diff,
      call: initialState.call,
      score: initialState.score,
      range: rangeSig.get(),
      blinkMode: blinkModeSig.get(),
      autoBlink: autoBlinkSig.get(),
      pinnedWeek: pinnedWeekSig.get(),
      refreshBusy: refreshBusySig.get(),
    },
    onSelectNow: (id) => {
      userPinnedEditions = true;
      nowIdSig.set(id);
    },
    onSelectCompare: (id) => {
      userPinnedEditions = true;
      compareIdSig.set(id);
    },
    onToggleBlink: () => {
      autoBlinkSig.set(false);
      blinkModeSig.update((m) => (m === 'then' ? 'now' : 'then'));
    },
    onToggleAutoBlink: () => autoBlinkSig.update((v) => !v),
    onToggleOverlay: () => {
      autoBlinkSig.set(false);
      blinkModeSig.update((m) => (m === 'overlay' ? 'now' : 'overlay'));
    },
    onSelectRange: (nextRange) => rangeSig.set(nextRange),
    onRefreshEia: () => void handleRefreshEia(),
    onPinWeek: (week) => pinnedWeekSig.set(week),
  });

  const revisionsTable = createRevisionsTable({
    scope,
    initialDiff: initialState.diff,
    onTogglePin: (week) =>
      pinnedWeekSig.update((prev) => (prev === week ? null : week)),
  });

  const provenanceDrawer = createProvenanceDrawer({
    onImportVintage: (imported) => {
      saveCustomVintage(imported);
      batch(() => {
        vintagesSig.update((prev) => mergeVintageLists(prev, [imported]));
        compareIdSig.set(imported.id);
      });
      noticeBar.show(
        `Imported point-in-time vintage ${imported.releaseDate}.`,
        'success',
      );
    },
    onError: (msg) => noticeBar.show(msg, 'error'),
  });

  const inspectDrawerEl = el(
    'details',
    {
      className: 'd4-card d4-release-inspect',
      on: {
        toggle: () => {
          if (inspectDrawerEl.open) chartPanel.redraw();
        },
      },
    },
    el('summary', {
      className: 'd4-release-inspect__summary',
      text: 'Inspect chart, revisions & cryptographic proof',
    }),
    el(
      'div',
      { className: 'd4-release-inspect__body' },
      chartPanel.element,
      revisionsTable.element,
      provenanceDrawer.element,
    ),
  );

  effect(
    scope,
    [
      vintagesSig,
      contextSpineSig,
      serverArchiveMetaSig,
      nowIdSig,
      compareIdSig,
      rangeSig,
      blinkModeSig,
      autoBlinkSig,
      activeCallSig,
      loadingCallSig,
      latestLocalSig,
      pinnedWeekSig,
      refreshBusySig,
      lockBusySig,
    ],
    () => {
      const state = getActiveState();
      const archiveMeta = serverArchiveMetaSig.get();
      const loading = loadingCallSig.get();
      const call = state.call;
      const latestObs = state.nowVintage.observations[state.nowVintage.observations.length - 1];

      if (call) {
        let slot = schedule;
        try {
          slot = canonicalReleaseCutoff(call.payload.seriesId, call.payload.targetWeek);
        } catch {
          // Fallback to active slot
        }
        let subtitle = `Locked before cutoff (${slot.displayEt}). Reopen this link after release.`;
        if (state.score) subtitle = 'Scored against the EIA release capture.';
        else if (state.firstObserved) subtitle = 'The original release was not verified. No score.';
        else if (Date.now() >= Date.parse(slot.releaseCutoffAt)) subtitle = 'Cutoff passed. Waiting for EIA release data.';
        heroHeading.update({
          eyebrow: 'EIA WEEKLY NATURAL GAS STORAGE',
          title: `Wk ${call.payload.targetWeek} call receipt`,
          description: subtitle,
        });
      } else {
        let lastPrintText = '';
        if (latestObs && state.nowVintage.origin !== 'specimen') {
          lastPrintText = ` Last print: ${formatSignedBcf(latestObs.value)} Bcf (Wk ${latestObs.weekEnding}).`;
        } else if (archiveMeta.backend !== 'checking' && latestObs) {
          lastPrintText = ` Sample archive: ${formatSignedBcf(latestObs.value)} Bcf (Wk ${latestObs.weekEnding}).`;
        }
        heroHeading.update({
          eyebrow: 'EIA WEEKLY NATURAL GAS STORAGE',
          title: `Prints ${schedule.displayEt}`,
          description: `Lock your call before release, then reopen the same link afterward to check first print and revisions.${lastPrintText}`,
        });
      }

      const showReceipt = loading || call !== null;
      setChildren(primarySlotEl, [showReceipt ? receiptCard.element : callFormPanel.element]);
      receiptCard.update({
        call,
        score: state.score,
        firstObserved: state.firstObserved,
        nowVintage: state.nowVintage,
        schedule,
        loading,
      });
      callFormPanel.update({ busy: lockBusySig.get() });

      const lastLocal = latestLocalSig.get();
      if (!showReceipt && lastLocal) {
        savedCallBarEl.hidden = false;
        savedCallTextEl.textContent = `Saved on this device: ${formatSignedBcf(lastLocal.payload.point)} Bcf (Wk ${lastLocal.payload.targetWeek})`;
      } else {
        savedCallBarEl.hidden = true;
      }

      chartPanel.update({
        vintages: state.list,
        nowVintage: state.nowVintage,
        thenVintage: state.thenVintage,
        contextSpine: contextSpineSig.get(),
        diff: state.diff,
        call,
        score: state.score,
        range: rangeSig.get(),
        blinkMode: blinkModeSig.get(),
        autoBlink: autoBlinkSig.get(),
        pinnedWeek: pinnedWeekSig.get(),
        refreshBusy: refreshBusySig.get(),
      });

      revisionsTable.update({
        diff: state.diff,
        thenVintage: state.thenVintage,
        pinnedWeek: pinnedWeekSig.get(),
      });

      provenanceDrawer.update({
        nowVintage: state.nowVintage,
        thenVintage: state.thenVintage,
        contextSpine: contextSpineSig.get(),
        serverArchiveBackend: archiveMeta.backend,
        serverArchiveCount: archiveMeta.count,
        call,
      });

      writeReleaseUrlState({
        series: 'eia-natgas',
        releaseId: userPinnedEditions ? state.nowVintage.id : null,
        compareId: userPinnedEditions ? state.thenVintage.id : null,
        callId: call?.proofTier === 'server-receipt' ? call.id : pendingUrlCallId,
        range: rangeSig.get(),
      });
    },
  );

  // Scoped keyboard shortcuts when drawer chart is visible
  scope.listen(window, 'keydown', (ev) => {
    if (!inspectDrawerEl.open) return;
    const tag = (ev.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON') return;
    if (ev.code === 'Space' && !ev.repeat) {
      ev.preventDefault();
      autoBlinkSig.set(false);
      blinkModeSig.update((m) => (m === 'then' ? 'now' : 'then'));
    } else if (ev.key === 'd' || ev.key === 'D') {
      autoBlinkSig.set(false);
      blinkModeSig.update((m) => (m === 'overlay' ? 'now' : 'overlay'));
    } else if (ev.key === 'ArrowLeft') {
      chartPanel.stepScrub(-1);
    } else if (ev.key === 'ArrowRight') {
      chartPanel.stepScrub(1);
    }
  });

  function selectBestServerEditions(call: StoredCallRecord | null) {
    if (userPinnedEditions || serverVintagesCache.length === 0) return;
    if (call) {
      const covering = serverVintagesCache.filter((v) =>
        v.observations.some((o) => o.weekEnding === call.payload.targetWeek),
      );
      if (covering.length > 0) {
        const latestCovering = covering[covering.length - 1]!;
        const idx = serverVintagesCache.indexOf(latestCovering);
        if (idx > 0) compareIdSig.set(serverVintagesCache[idx - 1]!.id);
        nowIdSig.set(latestCovering.id);
        return;
      }
    }
    if (serverVintagesCache.length >= 2) {
      compareIdSig.set(serverVintagesCache[serverVintagesCache.length - 2]!.id);
      nowIdSig.set(serverVintagesCache[serverVintagesCache.length - 1]!.id);
    } else {
      const latestServer = serverVintagesCache[serverVintagesCache.length - 1]!;
      const fallbackCompare =
        vintagesSig
          .get()
          .filter((v) => v.id !== latestServer.id)
          .at(-1) ?? latestServer;
      compareIdSig.set(fallbackCompare.id);
      nowIdSig.set(latestServer.id);
    }
  }

  void loadServerVintages().then((res) => {
    if (scope.disposed) return;
    serverArchiveMetaSig.set({ backend: res.backend, count: res.vintages.length });
    if (res.vintages.length === 0) return;
    serverVintagesCache = res.vintages;
    batch(() => {
      const merged = mergeVintageLists(vintagesSig.get(), res.vintages);
      vintagesSig.set(merged);
      selectBestServerEditions(activeCallSig.get());
    });
  });

  void loadEiaContextSpine().then((spine) => {
    if (!scope.disposed && spine) {
      diagnostics.record('vintage-load', `Spine loaded (${spine.observations.length}w)`);
      contextSpineSig.set(spine);
    }
  });

  if (needsRemoteVerify && urlInit.callId) {
    const started = performance.now();
    void fetchAndVerifyReceipt(urlInit.callId)
      .then((verified) => {
        if (scope.disposed) return;
        pendingUrlCallId = verified.id;
        batch(() => {
          loadingCallSig.set(false);
          activeCallSig.set(verified);
          selectBestServerEditions(verified);
        });
        diagnostics.record('receipt-verify', `Verified ${verified.id}`, performance.now() - started);
      })
      .catch((err) => {
        if (scope.disposed) return;
        pendingUrlCallId = null;
        loadingCallSig.set(false);
        noticeBar.show(formatFailure(err), 'warning');
      });
  }

  function navLink(label: string, hash: '' | '#explorer' | '#rooms' | '#release', active = false) {
    return el('a', {
      className: 'd4-vs-nav-link',
      text: label,
      attrs: {
        href: hash || '#explorer',
        'aria-current': active ? 'page' : null,
      },
      on: {
        click: (ev) => {
          ev.preventDefault();
          if (active) return;
          navigateRoute(hash);
        },
      },
    });
  }

  const root = createPageSurface({
    brand: 'D4DA',
    brandHref: '#explorer',
    onBrandClick: (ev) => {
      ev.preventDefault();
      navigateRoute('');
    },
    actions: [
      navLink('Explore', ''),
      navLink('Forecast rooms', '#rooms'),
      navLink('EIA Release', '#release', true),
    ],
    children: [
      noticeBar.element,
      heroHeading.element,
      primarySlotEl,
      savedCallBarEl,
      inspectDrawerEl,
    ],
  });

  setChildren(container, [root]);

  return () => {
    scope.dispose();
    setChildren(container, []);
  };
}
