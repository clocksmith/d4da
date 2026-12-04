/**
 * D4DA Release Workbench — Thin Vanilla Orchestrator.
 * Composes AnswerStrip, ChartPanel, RevisionsTable, CallFormPanel, and ProvenanceDrawer,
 * synchronizing URL state, server vintage archives, and pre-release receipts.
 */

import { DiagnosticsLog } from '../../vanilla/core/diagnostics';
import { formatFailure } from '../../vanilla/core/failure';
import { el } from '../../vanilla/dom/dom';
import { batch, effect, Scope, signal } from '../../vanilla/dom/lifecycle';
import { createCopyLinkButton, createNoticeBar } from '../../vanilla/ui/controls';
import {
  EIA_SPECIMEN_CALL,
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
  saveLocalNote,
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
import { diffVintages, parseLiveEiaWngsr, scoreForecastAgainstFirstPrint } from './vintage';
import { createAnswerStrip } from './views/AnswerStrip';
import { createCallFormPanel, type CallDraft } from './views/CallFormPanel';
import { createChartPanel } from './views/ChartPanel';
import { createProvenanceDrawer } from './views/ProvenanceDrawer';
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

  const localInitialCall = urlInit.callId
    ? findLocalCallById(urlInit.callId)
    : loadLocalCalls().at(-1) ?? EIA_SPECIMEN_CALL;
  const activeCallSig = signal<StoredCallRecord | null>(localInitialCall);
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
      ? scoreForecastAgainstFirstPrint(list, call)
      : null;
    return { list, nowVintage, thenVintage, diff, call, score };
  }

  const noticeBar = createNoticeBar();
  const initialState = getActiveState();

  const answerStrip = createAnswerStrip({
    onQuickBlink: () => {
      autoBlinkSig.set(false);
      blinkModeSig.update((m) => (m === 'then' ? 'now' : 'then'));
    },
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
        `Captured live EIA edition ${captured.releaseDate} (${captured.sourceArtifactHash?.slice(0, 18)}...).`,
        'success',
      );
    } catch (err) {
      noticeBar.show(
        `Could not capture live EIA release: ${err instanceof Error ? err.message : String(err)}. Retained existing editions.`,
        'warning',
      );
    } finally {
      refreshBusySig.set(false);
    }
  }

  async function handleSubmitServerReceipt(draft: CallDraft): Promise<void> {
    if (lockBusySig.get()) return;
    lockBusySig.set(true);
    const started = performance.now();
    try {
      const stored = await submitPreReleaseCall(draft);
      pendingUrlCallId = stored.id;
      activeCallSig.set(stored);
      diagnostics.record(
        'receipt-submit',
        `Issued receipt ${stored.id} for ${stored.payload.targetWeek}`,
        performance.now() - started,
      );
      noticeBar.show(
        `Server receipt ${stored.id} locked before cutoff (${stored.payload.releaseCutoffAt}). Link updated.`,
        'success',
      );
    } catch (err) {
      noticeBar.show(formatFailure(err), 'error');
    } finally {
      lockBusySig.set(false);
    }
  }

  function handleSaveLocalNote(draft: CallDraft): void {
    try {
      const noteRecord = saveLocalNote(draft);
      pendingUrlCallId = null;
      activeCallSig.set(noteRecord);
      noticeBar.show(
        'Saved personal local note (browser clock only — not shareable pre-release proof).',
        'warning',
      );
    } catch (err) {
      noticeBar.show(formatFailure(err), 'error');
    }
  }

  const chartPanel = createChartPanel({
    scope,
    diagnostics,
    initialState: {
      vintages: initialState.list,
      nowVintage: initialState.nowVintage,
      thenVintage: initialState.thenVintage,
      contextSpine: contextSpineSig.get(),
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
    onSelectRange: (next) => rangeSig.set(next),
    onRefreshEia: () => void handleRefreshEia(),
    onPinWeek: (week) => pinnedWeekSig.set(week),
  });

  const revisionsTable = createRevisionsTable({
    scope,
    initialDiff: initialState.diff,
    onTogglePin: (week) =>
      pinnedWeekSig.update((prev) => (prev === week ? null : week)),
  });

  const callFormPanel = createCallFormPanel({
    schedule,
    onSubmitServer: (draft) => void handleSubmitServerReceipt(draft),
    onSaveLocal: handleSaveLocalNote,
  });

  const provenanceDrawer = createProvenanceDrawer({
    onImportVintage: (imported) => {
      saveCustomVintage(imported);
      batch(() => {
        vintagesSig.update((prev) => mergeVintageLists(prev, [imported]));
        compareIdSig.set(imported.id);
      });
      noticeBar.show(
        `Imported point-in-time vintage ${imported.releaseDate} (${imported.observations.length} observations).`,
        'success',
      );
    },
    onError: (msg) => noticeBar.show(msg, 'error'),
  });

  effect(scope, [autoBlinkSig], () => {
    if (!autoBlinkSig.get()) return;
    const timer = window.setInterval(() => {
      blinkModeSig.update((m) => (m === 'then' ? 'now' : 'then'));
    }, 1150);
    return () => window.clearInterval(timer);
  });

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
      pinnedWeekSig,
      refreshBusySig,
      lockBusySig,
    ],
    () => {
      const state = getActiveState();
      const archiveMeta = serverArchiveMetaSig.get();

      answerStrip.update({
        nowVintage: state.nowVintage,
        thenVintage: state.thenVintage,
        diff: state.diff,
        call: state.call,
        score: state.score,
        schedule,
      });

      chartPanel.update({
        vintages: state.list,
        nowVintage: state.nowVintage,
        thenVintage: state.thenVintage,
        contextSpine: contextSpineSig.get(),
        diff: state.diff,
        call: state.call,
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

      callFormPanel.update({
        call: state.call,
        busy: lockBusySig.get(),
      });

      provenanceDrawer.update({
        nowVintage: state.nowVintage,
        thenVintage: state.thenVintage,
        contextSpine: contextSpineSig.get(),
        serverArchiveBackend: archiveMeta.backend,
        serverArchiveCount: archiveMeta.count,
      });

      writeReleaseUrlState({
        series: 'eia-natgas',
        releaseId: userPinnedEditions ? state.nowVintage.id : null,
        compareId: userPinnedEditions ? state.thenVintage.id : null,
        callId: state.call?.proofTier === 'server-receipt' ? state.call.id : pendingUrlCallId,
        range: rangeSig.get(),
      });
    },
  );

  // Scoped keyboard shortcuts
  scope.listen(window, 'keydown', (ev) => {
    const tag = (ev.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON') return;
    if (ev.code === 'Space' && !ev.repeat) {
      ev.preventDefault();
      autoBlinkSig.set(false);
      blinkModeSig.set('then');
    } else if (ev.key === 'b' || ev.key === 'B') {
      autoBlinkSig.update((v) => !v);
    } else if (ev.key === 'd' || ev.key === 'D') {
      autoBlinkSig.set(false);
      blinkModeSig.update((m) => (m === 'overlay' ? 'now' : 'overlay'));
    } else if (ev.key === 'ArrowLeft') {
      ev.preventDefault();
      chartPanel.stepScrub(-1);
    } else if (ev.key === 'ArrowRight') {
      ev.preventDefault();
      chartPanel.stepScrub(1);
    } else if (ev.key === 'Escape') {
      pinnedWeekSig.set(null);
    }
  });

  scope.listen(window, 'keyup', (ev) => {
    const tag = (ev.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON') return;
    if (ev.code === 'Space' && !autoBlinkSig.get()) {
      blinkModeSig.set('now');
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
        if (idx > 0) {
          compareIdSig.set(serverVintagesCache[idx - 1]!.id);
        }
        nowIdSig.set(latestCovering.id);
        return;
      }
    }
    if (serverVintagesCache.length >= 2) {
      compareIdSig.set(serverVintagesCache[serverVintagesCache.length - 2]!.id);
      nowIdSig.set(serverVintagesCache[serverVintagesCache.length - 1]!.id);
    }
  }

  // Non-blocking background hydrations:
  // 1) Server-archived point-in-time vintages (survives browser clears & shared links)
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

  // 2) 585-week revised baseline spine (strictly background context)
  void loadEiaContextSpine().then((spine) => {
    if (!scope.disposed && spine) {
      diagnostics.record('vintage-load', `Spine loaded (${spine.observations.length}w)`);
      contextSpineSig.set(spine);
    }
  });

  // 3) Reopen-link cryptographic receipt verification
  if (urlInit.callId && !urlInit.callId.startsWith('local-') && !urlInit.callId.startsWith('specimen-')) {
    const started = performance.now();
    void fetchAndVerifyReceipt(urlInit.callId)
      .then((verified) => {
        if (scope.disposed) return;
        pendingUrlCallId = verified.id;
        batch(() => {
          activeCallSig.set(verified);
          selectBestServerEditions(verified);
        });
        diagnostics.record('receipt-verify', `Verified ${verified.id}`, performance.now() - started);
      })
      .catch((err) => {
        if (scope.disposed) return;
        pendingUrlCallId = null;
        noticeBar.show(formatFailure(err), 'warning');
      });
  }

  const root = el(
    'div',
    { className: 'd4-page' },
    el(
      'div',
      { className: 'd4-container d4-release-shell' },
      el(
        'header',
        { className: 'd4-release-header' },
        el(
          'div',
          { className: 'd4-release-brand-wrap' },
          el('a', { className: 'd4-release-brand', text: 'D4DA', attrs: { href: '#release' } }),
          el('span', {
            className: 'd4-release-series-title',
            text: 'See what was known then · EIA Lower 48 Natural Gas Storage (Bcf)',
          }),
        ),
        el(
          'nav',
          { className: 'd4-main-nav', attrs: { 'aria-label': 'D4DA views' } },
          el('a', { text: 'Release', attrs: { href: '#release', 'aria-current': 'page' } }),
          el('a', { text: 'Explore', attrs: { href: '#explorer' } }),
          el('a', { text: 'Rooms', attrs: { href: '#rooms' } }),
          createCopyLinkButton(scope),
        ),
      ),
      noticeBar.element,
      answerStrip.element,
      chartPanel.element,
      el('section', { className: 'd4-release-grid' }, revisionsTable.element, callFormPanel.element),
      provenanceDrawer.element,
    ),
  );

  container.replaceChildren(root);
  scope.onDispose(() => {
    container.replaceChildren();
  });

  return () => {
    scope.dispose();
  };
}
