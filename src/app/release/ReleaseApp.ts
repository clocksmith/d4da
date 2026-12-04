/**
 * D4DA Release Workbench — Pure Vanilla Web Architecture.
 * Reopen one calm, verified link next week: what printed, what you called beforehand,
 * and which prior numbers quietly shifted.
 */

import { DiagnosticsLog } from '../../vanilla/core/diagnostics';
import { formatFailure } from '../../vanilla/core/failure';
import { el, keyedList, setChildren, setText } from '../../vanilla/dom/dom';
import { batch, effect, Scope, signal } from '../../vanilla/dom/lifecycle';
import {
  createActionButton,
  createCopyLinkButton,
  createNoticeBar,
  createSegmentedControl,
} from '../../vanilla/ui/controls';
import {
  EIA_SPECIMEN_CALL,
  EIA_SPECIMEN_VINTAGES,
  loadEiaContextSpine,
  loadSavedVintages,
  nextUpcomingEiaRelease,
  saveCustomVintage,
} from './eia-vintages';
import {
  fetchAndVerifyReceipt,
  findLocalCallById,
  loadLocalCalls,
  saveLocalNote,
  submitPreReleaseCall,
} from './receipts';
import { ReleaseChart, type BlinkMode, type ChartScrubPoint } from './ReleaseChart';
import type {
  FirstPrintScore,
  RangeWindow,
  RevisionDelta,
  StoredCallRecord,
  VintageDiff,
  VintageSnapshot,
} from './types';
import { readReleaseUrlState, writeReleaseUrlState } from './url-state';
import {
  diffVintages,
  parseImportedArchiveJson,
  parseLiveEiaWngsr,
  scoreForecastAgainstFirstPrint,
} from './vintage';

function formatSignedBcf(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return rounded > 0 ? `+${rounded}` : `${rounded}`;
}

function proofBadgeMeta(call: StoredCallRecord | null): {
  label: string;
  className: string;
} {
  if (!call) {
    return {
      label: 'NO ACTIVE CALL',
      className: 'd4-badge d4-badge--neutral',
    };
  }
  if (call.proofTier === 'server-receipt' && call.verified) {
    return {
      label: 'SERVER RECEIPT · PRE-RELEASE',
      className: 'd4-badge d4-badge--success',
    };
  }
  if (call.proofTier === 'local-note') {
    return {
      label: 'LOCAL NOTE · PERSONAL',
      className: 'd4-badge d4-badge--warning',
    };
  }
  return {
    label: 'SPECIMEN CALL · EXAMPLE',
    className: 'd4-badge d4-badge--neutral',
  };
}

function originBadgeMeta(vintage: VintageSnapshot): {
  label: string;
  className: string;
} {
  if (vintage.origin === 'live-capture') {
    return { label: 'LIVE EIA CAPTURE', className: 'd4-badge d4-badge--success' };
  }
  if (vintage.origin === 'imported-archive') {
    return { label: 'ARCHIVED IMPORT', className: 'd4-badge d4-badge--cyan' };
  }
  return { label: 'SPECIMEN VINTAGE', className: 'd4-badge d4-badge--neutral' };
}

export function mountReleaseApp(container: HTMLElement): () => void {
  const scope = new Scope();
  const diagnostics = new DiagnosticsLog(120);
  const urlInit = readReleaseUrlState();

  const savedVintages = loadSavedVintages();
  const initialVintages = [...EIA_SPECIMEN_VINTAGES];
  for (const extra of savedVintages) {
    if (!initialVintages.some((v) => v.id === extra.id)) {
      initialVintages.push(extra);
    }
  }
  initialVintages.sort((a, b) => a.releaseInstant.localeCompare(b.releaseInstant));

  const vintagesSig = signal<VintageSnapshot[]>(initialVintages);
  const contextSpineSig = signal<VintageSnapshot | null>(null);

  const defaultNowId =
    initialVintages.find((v) => v.id === urlInit.releaseId)?.id ??
    initialVintages[initialVintages.length - 1]!.id;
  const fallbackCompareIndex = Math.max(0, initialVintages.length - 4);
  const defaultCompareId =
    initialVintages.find((v) => v.id === urlInit.compareId)?.id ??
    initialVintages[fallbackCompareIndex]!.id;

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
  const schedule = nextUpcomingEiaRelease();

  const noticeBar = createNoticeBar();

  // Compute active vintages, diff, and first-print score on demand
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
    return {
      list,
      nowVintage,
      thenVintage,
      diff,
      call,
      score,
    };
  }

  // Answer Strip KPI elements
  const printedValueEl = el('div', { className: 'd4-release-kpi__value' });
  const printedMetaEl = el('div', { className: 'd4-release-kpi__meta' });
  const printedBadgeEl = el('span', { className: 'd4-badge d4-badge--neutral' });

  const calledValueEl = el('div', { className: 'd4-release-kpi__value' });
  const calledMetaEl = el('div', { className: 'd4-release-kpi__meta' });
  const calledBadgeEl = el('span', { className: 'd4-badge d4-badge--neutral' });

  const shiftedValueEl = el('div', { className: 'd4-release-kpi__value' });
  const shiftedMetaEl = el('div', { className: 'd4-release-kpi__meta' });
  const shiftedQuickBlinkBtn = createActionButton({
    label: 'Blink Δ',
    variant: 'ghost',
    size: 'sm',
    title: 'Toggle As known then view (Space)',
    onClick: () => {
      autoBlinkSig.set(false);
      blinkModeSig.update((m) => (m === 'then' ? 'now' : 'then'));
    },
  });

  // Chart selectors & controls
  const nowSelect = el('select', {
    className: 'd4-release-select',
    attrs: { 'aria-label': 'Now edition' },
    on: {
      change: () => {
        nowIdSig.set(nowSelect.value);
      },
    },
  });

  const compareSelect = el('select', {
    className: 'd4-release-select',
    attrs: { 'aria-label': 'As known then edition' },
    on: {
      change: () => {
        compareIdSig.set(compareSelect.value);
      },
    },
  });

  const blinkBtn = createActionButton({
    label: 'Blink (Space)',
    size: 'sm',
    title: 'Hold Space or click to toggle between Now and As known then',
    onClick: () => {
      autoBlinkSig.set(false);
      blinkModeSig.update((m) => (m === 'then' ? 'now' : 'then'));
    },
  });

  const autoBlinkBtn = createActionButton({
    label: 'Auto',
    variant: 'ghost',
    size: 'sm',
    title: 'Toggle steady blink comparison (B)',
    onClick: () => {
      autoBlinkSig.update((v) => !v);
    },
  });

  const overlayBtn = createActionButton({
    label: 'Overlay Δ',
    variant: 'ghost',
    size: 'sm',
    title: 'Show Now, As known then, and amber revision stems together (D)',
    onClick: () => {
      autoBlinkSig.set(false);
      blinkModeSig.update((m) => (m === 'overlay' ? 'now' : 'overlay'));
    },
  });

  const rangeControl = createSegmentedControl<RangeWindow>({
    ariaLabel: 'Chart time window',
    initial: rangeSig.get(),
    choices: [
      { value: '12w', label: '12W' },
      { value: '26w', label: '26W' },
      { value: '1y', label: '1Y' },
      { value: 'all', label: 'ALL' },
    ],
    onSelect: (next) => {
      rangeSig.set(next);
    },
  });

  const refreshEiaBtn = createActionButton({
    label: 'Refresh EIA',
    variant: 'ghost',
    size: 'sm',
    title: 'Capture latest EIA Lower 48 release bytes from /api/room-sources/eia-storage',
    onClick: () => {
      void handleRefreshEia();
    },
  });

  async function handleRefreshEia() {
    if (refreshBusySig.get()) return;
    refreshBusySig.set(true);
    refreshEiaBtn.disabled = true;
    refreshEiaBtn.textContent = 'Refreshing...';
    const started = performance.now();
    try {
      const response = await fetch('/api/room-sources/eia-storage', {
        cache: 'no-store',
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} from /api/room-sources/eia-storage`);
      }
      const bytes = new Uint8Array(await response.arrayBuffer());
      const latestSpecimen = vintagesSig.get()[vintagesSig.get().length - 1]!;
      const captured = await parseLiveEiaWngsr(bytes, {
        sourceUrl:
          response.headers.get('X-D4DA-Source-URL') ?? 'https://ir.eia.gov/ngs/wngsr.json',
        fetchedAt:
          response.headers.get('X-D4DA-Source-Fetched-At') ?? new Date().toISOString(),
        origin: 'live-capture',
        kind: 'captured-live',
        baselineObservations: latestSpecimen.observations,
      });

      saveCustomVintage(captured);
      batch(() => {
        const nextList = vintagesSig
          .get()
          .filter((item) => item.id !== captured.id)
          .concat(captured)
          .sort((a, b) => a.releaseInstant.localeCompare(b.releaseInstant));
        vintagesSig.set(nextList);
        compareIdSig.set(nowIdSig.get());
        nowIdSig.set(captured.id);
      });
      diagnostics.record(
        'source-refresh',
        `Captured ${captured.id}`,
        performance.now() - started,
      );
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
      refreshEiaBtn.disabled = false;
      refreshEiaBtn.textContent = 'Refresh EIA';
    }
  }

  // Scrub HUD bar
  const scrubWeekEl = el('span', { className: 'd4-release-hud__week' });
  const scrubThenEl = el('span', { className: 'd4-release-hud__then' });
  const scrubNowEl = el('span', { className: 'd4-release-hud__now' });
  const scrubDeltaEl = el('span', { className: 'd4-release-hud__delta' });
  const scrubCallEl = el('span', { className: 'd4-release-hud__call' });
  const clearPinBtn = createActionButton({
    label: 'Unpin',
    variant: 'ghost',
    size: 'sm',
    onClick: () => pinnedWeekSig.set(null),
  });
  clearPinBtn.hidden = true;

  const scrubHudEl = el(
    'div',
    { className: 'd4-release-hud', attrs: { 'aria-live': 'off' } },
    scrubWeekEl,
    scrubThenEl,
    scrubNowEl,
    scrubDeltaEl,
    scrubCallEl,
    clearPinBtn,
  );

  function renderScrubPoint(pt: ChartScrubPoint | null) {
    if (!pt) {
      const { nowVintage, thenVintage, diff } = getActiveState();
      const latestObs = nowVintage.observations[nowVintage.observations.length - 1];
      setText(
        scrubWeekEl,
        latestObs ? `Wk ${latestObs.weekEnding}` : 'Scrub chart to inspect',
      );
      const thenVal =
        latestObs &&
        thenVintage.observations.find((o) => o.weekEnding === latestObs.weekEnding)?.value;
      setText(
        scrubThenEl,
        thenVal !== undefined ? `Then ${formatSignedBcf(thenVal)}` : 'Then —',
      );
      setText(
        scrubNowEl,
        latestObs ? `Now ${formatSignedBcf(latestObs.value)} Bcf` : 'Now —',
      );
      setText(
        scrubDeltaEl,
        diff.revised.length > 0
          ? `${diff.revised.length} prior revisions`
          : 'No prior revisions',
      );
      setText(scrubCallEl, 'Hover or ←/→ step · Click to pin week');
      clearPinBtn.hidden = true;
      return;
    }

    setText(scrubWeekEl, `Wk ${pt.weekEnding}${pt.pinned ? ' (pinned)' : ''}`);
    setText(
      scrubThenEl,
      pt.thenValue !== null ? `Then ${formatSignedBcf(pt.thenValue)}` : 'Then —',
    );
    setText(
      scrubNowEl,
      pt.nowValue !== null
        ? `Now ${formatSignedBcf(pt.nowValue)} Bcf`
        : pt.spineValue !== null
          ? `Spine ${formatSignedBcf(pt.spineValue)} Bcf`
          : 'Unprinted',
    );
    setText(
      scrubDeltaEl,
      pt.delta !== null && pt.delta !== 0
        ? `Shift ${formatSignedBcf(pt.delta)} Bcf`
        : 'Shift 0',
    );
    if (pt.callPoint !== null) {
      const fpText =
        pt.firstPrint !== null ? ` · 1st print ${formatSignedBcf(pt.firstPrint)}` : '';
      setText(
        scrubCallEl,
        `Call ${formatSignedBcf(pt.callPoint)} [${formatSignedBcf(pt.callLow ?? pt.callPoint)}, ${formatSignedBcf(pt.callHigh ?? pt.callPoint)}]${fpText}`,
      );
    } else {
      setText(scrubCallEl, '');
    }
    clearPinBtn.hidden = !pt.pinned;
  }

  // Canvas & ReleaseChart instance
  const canvasEl = el('canvas', {
    className: 'd4-release-canvas',
    attrs: {
      role: 'img',
      'aria-label':
        'EIA Lower 48 natural gas storage point-in-time blink comparison chart',
    },
  });
  const canvasWrapEl = el('div', { className: 'd4-release-canvas-wrap' }, canvasEl);

  const initialState = getActiveState();
  const chart = new ReleaseChart({
    canvas: canvasEl,
    scope,
    diagnostics,
    initialState: {
      nowVintage: initialState.nowVintage,
      thenVintage: initialState.thenVintage,
      contextSpine: contextSpineSig.get(),
      call: initialState.call,
      score: initialState.score,
      range: rangeSig.get(),
      blinkMode: blinkModeSig.get(),
      pinnedWeek: pinnedWeekSig.get(),
    },
    onScrub: renderScrubPoint,
    onPinWeek: (week) => pinnedWeekSig.set(week),
  });

  // Lower-left: Revisions table (keyedList)
  const revisionsBodyEl = el('tbody');
  const revisionsListSig = signal<readonly RevisionDelta[]>(initialState.diff.revised);
  const newPrintsSummaryEl = el('div', { className: 'd4-release-new-prints' });

  keyedList(
    revisionsBodyEl,
    scope,
    revisionsListSig,
    (row) => row.weekEnding,
    (row) => {
      let currentRow = row;
      const weekCell = el('td', { className: 'd4-mono', text: row.weekEnding });
      const thenCell = el('td', {
        className: 'd4-mono d4-release-num d4-text-cyan',
        text: formatSignedBcf(row.thenValue),
      });
      const nowCell = el('td', {
        className: 'd4-mono d4-release-num d4-text-lime',
        text: formatSignedBcf(row.nowValue),
      });
      const deltaCell = el('td', {
        className: 'd4-mono d4-release-num d4-text-warning',
        text: `${formatSignedBcf(row.delta)} Bcf`,
      });
      const tr = el(
        'tr',
        {
          className: 'd4-release-rev-row',
          attrs: { tabindex: '0' },
          on: {
            click: () => {
              pinnedWeekSig.update((prev) =>
                prev === currentRow.weekEnding ? null : currentRow.weekEnding,
              );
            },
            keydown: (ev) => {
              if (ev.key === 'Enter' || ev.key === ' ') {
                ev.preventDefault();
                pinnedWeekSig.update((prev) =>
                  prev === currentRow.weekEnding ? null : currentRow.weekEnding,
                );
              }
            },
          },
        },
        weekCell,
        thenCell,
        nowCell,
        deltaCell,
      );

      return {
        element: tr,
        update: (nextRow) => {
          currentRow = nextRow;
          setText(weekCell, nextRow.weekEnding);
          setText(thenCell, formatSignedBcf(nextRow.thenValue));
          setText(nowCell, formatSignedBcf(nextRow.nowValue));
          setText(deltaCell, `${formatSignedBcf(nextRow.delta)} Bcf`);
          tr.classList.toggle(
            'is-pinned',
            pinnedWeekSig.get() === nextRow.weekEnding,
          );
        },
      };
    },
    () =>
      el(
        'tr',
        null,
        el('td', {
          className: 'd4-text-muted',
          text: 'No prior numbers shifted between these editions.',
          attrs: { colspan: '4' },
        }),
      ),
  );

  // Lower-right: Pre-release call form
  const targetWeekSelect = el('select', {
    className: 'd4-release-select',
    attrs: { id: 'd4-call-week' },
  });
  const pastChoiceWeek = '2026-08-28';
  const upcomingOption = el('option', {
    text: `Wk ${schedule.targetWeek} · open until ${schedule.releaseCutoffAt.slice(0, 16).replace('T', ' ')}Z`,
    attrs: { value: 'upcoming' },
  });
  const pastOption = el('option', {
    text: `Wk ${pastChoiceWeek} · cutoff passed (${EIA_SPECIMEN_CALL.payload.releaseCutoffAt.slice(0, 16).replace('T', ' ')}Z)`,
    attrs: { value: 'past' },
  });
  setChildren(targetWeekSelect, [upcomingOption, pastOption]);

  const pointInput = el('input', {
    className: 'd4-input d4-release-input-num',
    attrs: {
      id: 'd4-call-point',
      type: 'number',
      step: '0.1',
      value: '28',
      required: true,
    },
  });
  const lowInput = el('input', {
    className: 'd4-input d4-release-input-num',
    attrs: {
      id: 'd4-call-low',
      type: 'number',
      step: '0.1',
      value: '20',
      required: true,
    },
  });
  const highInput = el('input', {
    className: 'd4-input d4-release-input-num',
    attrs: {
      id: 'd4-call-high',
      type: 'number',
      step: '0.1',
      value: '36',
      required: true,
    },
  });
  const noteInput = el('input', {
    className: 'd4-input',
    attrs: {
      id: 'd4-call-note',
      type: 'text',
      maxlength: '280',
      placeholder: 'Optional 1-line rationale',
    },
  });

  const lockServerBtn = el('button', {
    className: 'd4-btn d4-btn--primary',
    text: 'Lock with server receipt',
    attrs: { type: 'submit' },
  });
  const saveLocalBtn = createActionButton({
    label: 'Save local note',
    variant: 'ghost',
    onClick: () => handleSaveLocalNote(),
  });
  const receiptStatusEl = el('div', { className: 'd4-release-receipt-box' });

  function currentFormValues() {
    const mode = targetWeekSelect.value;
    const isUpcoming = mode === 'upcoming';
    return {
      seriesId: 'eia-natgas',
      targetWeek: isUpcoming ? schedule.targetWeek : pastChoiceWeek,
      releaseCutoffAt: isUpcoming
        ? schedule.releaseCutoffAt
        : EIA_SPECIMEN_CALL.payload.releaseCutoffAt,
      point: Number(pointInput.value),
      low: Number(lowInput.value),
      high: Number(highInput.value),
      note: noteInput.value,
    };
  }

  async function handleSubmitServerReceipt(ev: Event) {
    ev.preventDefault();
    if (lockBusySig.get()) return;
    lockBusySig.set(true);
    lockServerBtn.disabled = true;
    lockServerBtn.textContent = 'Locking receipt...';
    const started = performance.now();

    try {
      const vals = currentFormValues();
      const stored = await submitPreReleaseCall(vals);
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
      const msg = formatFailure(err);
      noticeBar.show(msg, 'error');
    } finally {
      lockBusySig.set(false);
      lockServerBtn.disabled = false;
      lockServerBtn.textContent = 'Lock with server receipt';
    }
  }

  function handleSaveLocalNote() {
    try {
      const vals = currentFormValues();
      const noteRecord = saveLocalNote(vals);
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

  const downloadReceiptBtn = createActionButton({
    label: 'Download receipt JSON',
    variant: 'ghost',
    size: 'sm',
    onClick: () => {
      const call = activeCallSig.get();
      if (!call) return;
      const blob = new Blob([JSON.stringify(call, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `d4da-call-${call.id}.json`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
  });

  // Provenance drawer internals
  const provenanceGridEl = el('div', { className: 'd4-release-provenance-grid' });
  const archiveFileInput = el('input', {
    className: 'd4-visually-hidden',
    attrs: {
      id: 'd4-archive-import',
      type: 'file',
      accept: '.json',
    },
    on: {
      change: () => {
        const file = archiveFileInput.files?.[0];
        if (!file) return;
        void file
          .text()
          .then((text) => parseImportedArchiveJson(text))
          .then((imported) => {
            saveCustomVintage(imported);
            batch(() => {
              vintagesSig.update((prev) =>
                prev
                  .filter((item) => item.id !== imported.id)
                  .concat(imported)
                  .sort((a, b) => a.releaseInstant.localeCompare(b.releaseInstant)),
              );
              compareIdSig.set(imported.id);
            });
            noticeBar.show(
              `Imported point-in-time vintage ${imported.releaseDate} (${imported.observations.length} observations).`,
              'success',
            );
          })
          .catch((err) => {
            noticeBar.show(formatFailure(err), 'error');
          })
          .finally(() => {
            archiveFileInput.value = '';
          });
      },
    },
  });

  const importArchiveBtn = createActionButton({
    label: 'Import archive JSON',
    variant: 'ghost',
    size: 'sm',
    onClick: () => archiveFileInput.click(),
  });

  // Synchronize options whenever vintages list changes
  effect(scope, [vintagesSig, nowIdSig, compareIdSig], () => {
    const list = vintagesSig.get();
    const nowId = nowIdSig.get();
    const compareId = compareIdSig.get();

    const buildOptions = (select: HTMLSelectElement, selectedId: string) => {
      const options = list.map((v) =>
        el('option', {
          text: v.label,
          attrs: { value: v.id, selected: v.id === selectedId ? true : null },
        }),
      );
      setChildren(select, options);
      select.value = selectedId;
    };

    buildOptions(nowSelect, nowId);
    buildOptions(compareSelect, compareId);
  });

  // Auto-blink interval manager
  effect(scope, [autoBlinkSig], () => {
    const active = autoBlinkSig.get();
    autoBlinkBtn.classList.toggle('d4-btn--primary', active);
    autoBlinkBtn.setAttribute('aria-pressed', active ? 'true' : 'false');
    if (!active) return;

    const timer = window.setInterval(() => {
      blinkModeSig.update((m) => (m === 'then' ? 'now' : 'then'));
    }, 1150);
    return () => window.clearInterval(timer);
  });

  // Main reactive UI & chart sync
  effect(
    scope,
    [
      vintagesSig,
      contextSpineSig,
      nowIdSig,
      compareIdSig,
      rangeSig,
      blinkModeSig,
      activeCallSig,
      pinnedWeekSig,
    ],
    () => {
      const { nowVintage, thenVintage, diff, call, score } = getActiveState();
      const mode = blinkModeSig.get();

      blinkBtn.classList.toggle('d4-btn--primary', mode === 'then');
      blinkBtn.setAttribute('aria-pressed', mode === 'then' ? 'true' : 'false');
      overlayBtn.classList.toggle('d4-btn--primary', mode === 'overlay');
      overlayBtn.setAttribute('aria-pressed', mode === 'overlay' ? 'true' : 'false');
      rangeControl.setActive(rangeSig.get());

      // KPI 1: What printed
      const latestObs = nowVintage.observations[nowVintage.observations.length - 1];
      setText(
        printedValueEl,
        latestObs ? `${formatSignedBcf(latestObs.value)} Bcf` : '—',
      );
      setText(
        printedMetaEl,
        latestObs
          ? `Wk ${latestObs.weekEnding} · ${nowVintage.releaseDate}`
          : nowVintage.releaseDate,
      );
      const originMeta = originBadgeMeta(nowVintage);
      printedBadgeEl.className = originMeta.className;
      setText(printedBadgeEl, originMeta.label);

      // KPI 2: What you called
      const proofMeta = proofBadgeMeta(call);
      calledBadgeEl.className = proofMeta.className;
      setText(calledBadgeEl, proofMeta.label);
      if (!call) {
        setText(calledValueEl, 'No call locked');
        setText(calledMetaEl, `Next cutoff ${schedule.releaseDate} 14:30Z`);
      } else if (score) {
        const revNote =
          score.revisionDelta !== 0
            ? ` · revised to ${formatSignedBcf(score.latestValue)}`
            : '';
        setText(
          calledValueEl,
          `${formatSignedBcf(call.payload.point)} → ${formatSignedBcf(score.firstPrint)} Bcf`,
        );
        setText(
          calledMetaEl,
          `First-print Δ ${formatSignedBcf(score.error)} · ${score.covered ? 'in 80% band' : 'outside band'}${revNote}`,
        );
      } else {
        setText(calledValueEl, `${formatSignedBcf(call.payload.point)} Bcf`);
        setText(
          calledMetaEl,
          `80% [${formatSignedBcf(call.payload.low)}, ${formatSignedBcf(call.payload.high)}] · Wk ${call.payload.targetWeek}`,
        );
      }

      // KPI 3: What shifted
      const revCount = diff.revised.length;
      const maxDelta = diff.revised.reduce(
        (acc, item) => (Math.abs(item.delta) > Math.abs(acc) ? item.delta : acc),
        0,
      );
      setText(
        shiftedValueEl,
        revCount === 0
          ? '0 shifted'
          : `${revCount} prior ${revCount === 1 ? 'week' : 'weeks'}`,
      );
      setText(
        shiftedMetaEl,
        revCount === 0
          ? `Since ${thenVintage.releaseDate}`
          : `Max shift ${formatSignedBcf(maxDelta)} Bcf since ${thenVintage.releaseDate}`,
      );

      // Revisions table & new prints summary
      revisionsListSig.set(diff.revised);
      for (const rowEl of revisionsBodyEl.querySelectorAll('tr.d4-release-rev-row')) {
        const week = rowEl.firstElementChild?.textContent;
        rowEl.classList.toggle('is-pinned', week === pinnedWeekSig.get());
      }
      setText(
        newPrintsSummaryEl,
        diff.added.length > 0
          ? `New prints since ${thenVintage.releaseDate}: ${diff.added
              .map((o) => `${o.weekEnding} (${formatSignedBcf(o.value)})`)
              .join(' · ')}`
          : `Unchanged weeks shared: ${diff.unchangedCount}`,
      );

      // Receipt verification summary
      if (call) {
        const details: string[] = [
          `Target Wk ${call.payload.targetWeek}`,
          `Call ${formatSignedBcf(call.payload.point)} [${formatSignedBcf(call.payload.low)}, ${formatSignedBcf(call.payload.high)}]`,
        ];
        if (call.receipt) {
          details.push(`Server arrival ${call.receipt.payload.receivedAt}`);
          details.push(`Cutoff ${call.receipt.payload.releaseCutoffAt}`);
          details.push(`ID ${call.id}`);
        } else {
          details.push(call.proofSummary);
        }
        setChildren(receiptStatusEl, [
          el('div', { className: 'd4-release-receipt-box__title', text: proofMeta.label }),
          el('div', {
            className: 'd4-release-receipt-box__body d4-mono',
            text: details.join(' · '),
          }),
          call.payload.note
            ? el('div', {
                className: 'd4-text-muted',
                text: `Note: "${call.payload.note}"`,
              })
            : null,
          el('div', { className: 'd4-release-receipt-box__actions' }, downloadReceiptBtn),
        ]);
      } else {
        setChildren(receiptStatusEl, []);
      }

      // Provenance grid
      const spine = contextSpineSig.get();
      setChildren(provenanceGridEl, [
        el(
          'div',
          { className: 'd4-release-prov-card' },
          el('strong', { text: `Now: ${nowVintage.label}` }),
          el('div', {
            className: 'd4-mono d4-text-muted',
            text: `kind=${nowVintage.kind} · origin=${nowVintage.origin} · pointInTime=${String(nowVintage.isPointInTime)}`,
          }),
          el('div', { className: 'd4-text-secondary', text: nowVintage.provenanceNote }),
          nowVintage.sourceArtifactHash
            ? el('div', {
                className: 'd4-mono d4-text-dim',
                text: `hash=${nowVintage.sourceArtifactHash}`,
              })
            : null,
        ),
        el(
          'div',
          { className: 'd4-release-prov-card' },
          el('strong', { text: `As known then: ${thenVintage.label}` }),
          el('div', {
            className: 'd4-mono d4-text-muted',
            text: `kind=${thenVintage.kind} · origin=${thenVintage.origin} · pointInTime=${String(thenVintage.isPointInTime)}`,
          }),
          el('div', { className: 'd4-text-secondary', text: thenVintage.provenanceNote }),
        ),
        el(
          'div',
          { className: 'd4-release-prov-card' },
          el('strong', {
            text: spine
              ? `Context spine: ${spine.observations.length} weeks`
              : 'Context spine: loading...',
          }),
          el('div', {
            className: 'd4-mono d4-text-muted',
            text: 'kind=latest-revised-baseline · isPointInTime=false',
          }),
          el('div', {
            className: 'd4-text-secondary',
            text:
              spine?.provenanceNote ??
              '585-week latest revised history is kept strictly for seasonal context and never used as "as known then".',
          }),
        ),
      ]);

      // Update Canvas
      chart.setState({
        nowVintage,
        thenVintage,
        contextSpine: spine,
        call,
        score,
        range: rangeSig.get(),
        blinkMode: mode,
        pinnedWeek: pinnedWeekSig.get(),
      });

      // Keep persistent link synchronized
      writeReleaseUrlState({
        series: 'eia-natgas',
        releaseId: nowVintage.id,
        compareId: thenVintage.id,
        callId: call?.proofTier === 'server-receipt' ? call.id : pendingUrlCallId,
        range: rangeSig.get(),
      });
    },
  );

  // Keyboard shortcuts scoped cleanly to this view
  scope.listen(window, 'keydown', (ev) => {
    const target = ev.target as HTMLElement | null;
    const tag = target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON') {
      return;
    }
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
      chart.stepScrub(-1);
    } else if (ev.key === 'ArrowRight') {
      ev.preventDefault();
      chart.stepScrub(1);
    } else if (ev.key === 'Escape') {
      pinnedWeekSig.set(null);
    }
  });

  scope.listen(window, 'keyup', (ev) => {
    const target = ev.target as HTMLElement | null;
    const tag = target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON') {
      return;
    }
    if (ev.code === 'Space' && !autoBlinkSig.get()) {
      blinkModeSig.set('now');
    }
  });

  // Async non-blocking hydrations after immediate first paint:
  // 1) Load 585-week EIA context spine
  void loadEiaContextSpine().then((spine) => {
    if (!scope.disposed && spine) {
      diagnostics.record('vintage-load', `Spine loaded (${spine.observations.length}w)`);
      contextSpineSig.set(spine);
    }
  });

  // 2) If URL has ?call=<receiptId>, fetch and cryptographically verify from server
  if (urlInit.callId && !urlInit.callId.startsWith('local-') && !urlInit.callId.startsWith('specimen-')) {
    const started = performance.now();
    void fetchAndVerifyReceipt(urlInit.callId)
      .then((verified) => {
        if (scope.disposed) return;
        pendingUrlCallId = verified.id;
        activeCallSig.set(verified);
        diagnostics.record(
          'receipt-verify',
          `Verified ${verified.id}`,
          performance.now() - started,
        );
      })
      .catch((err) => {
        if (scope.disposed) return;
        pendingUrlCallId = null;
        noticeBar.show(formatFailure(err), 'warning');
      });
  }

  // Build calm, structured DOM tree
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
          el('a', {
            className: 'd4-release-brand',
            text: 'D4DA',
            attrs: { href: '#release' },
          }),
          el('span', {
            className: 'd4-release-series-title',
            text: 'EIA Lower 48 Natural Gas Storage · Bcf',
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

      // Answer Strip
      el(
        'section',
        { className: 'd4-release-answers', attrs: { 'aria-label': 'Release summary' } },
        el(
          'article',
          { className: 'd4-card d4-release-kpi' },
          el(
            'div',
            { className: 'd4-release-kpi__head' },
            el('span', { className: 'd4-section-title', text: 'What printed' }),
            printedBadgeEl,
          ),
          printedValueEl,
          printedMetaEl,
        ),
        el(
          'article',
          { className: 'd4-card d4-release-kpi' },
          el(
            'div',
            { className: 'd4-release-kpi__head' },
            el('span', { className: 'd4-section-title', text: 'What you called' }),
            calledBadgeEl,
          ),
          calledValueEl,
          calledMetaEl,
        ),
        el(
          'article',
          { className: 'd4-card d4-release-kpi' },
          el(
            'div',
            { className: 'd4-release-kpi__head' },
            el('span', { className: 'd4-section-title', text: 'What shifted' }),
            shiftedQuickBlinkBtn,
          ),
          shiftedValueEl,
          shiftedMetaEl,
        ),
      ),

      // Centerpiece Chart Card
      el(
        'section',
        { className: 'd4-card d4-release-chart-card', attrs: { 'aria-label': 'Point-in-time blink comparison' } },
        el(
          'div',
          { className: 'd4-release-toolbar' },
          el(
            'div',
            { className: 'd4-release-pickers' },
            el(
              'label',
              { className: 'd4-release-picker' },
              el('span', { className: 'd4-release-picker__label', text: 'Now' }),
              nowSelect,
            ),
            el(
              'label',
              { className: 'd4-release-picker' },
              el('span', { className: 'd4-release-picker__label', text: 'As known then' }),
              compareSelect,
            ),
          ),
          el(
            'div',
            { className: 'd4-release-actions' },
            blinkBtn,
            autoBlinkBtn,
            overlayBtn,
            rangeControl.element,
            refreshEiaBtn,
          ),
        ),
        scrubHudEl,
        canvasWrapEl,
      ),

      // Two-Column Workbench Grid
      el(
        'section',
        { className: 'd4-release-grid' },
        el(
          'article',
          { className: 'd4-card d4-release-panel' },
          el(
            'div',
            { className: 'd4-release-panel__head' },
            el('h2', { className: 'd4-section-title', text: 'Prior numbers that shifted' }),
            el('span', {
              className: 'd4-text-dim d4-mono',
              text: 'Click row to pin on chart',
            }),
          ),
          el(
            'div',
            { className: 'd4-release-table-wrap' },
            el(
              'table',
              { className: 'd4-release-table' },
              el(
                'thead',
                null,
                el(
                  'tr',
                  null,
                  el('th', { text: 'Week' }),
                  el('th', { className: 'd4-release-num', text: 'Then' }),
                  el('th', { className: 'd4-release-num', text: 'Now' }),
                  el('th', { className: 'd4-release-num', text: 'Shift' }),
                ),
              ),
              revisionsBodyEl,
            ),
          ),
          newPrintsSummaryEl,
        ),

        el(
          'article',
          { className: 'd4-card d4-release-panel' },
          el(
            'div',
            { className: 'd4-release-panel__head' },
            el('h2', { className: 'd4-section-title', text: 'Lock a pre-release call' }),
            el('span', {
              className: 'd4-text-dim d4-mono',
              text: 'Scored vs 1st print',
            }),
          ),
          el(
            'form',
            {
              className: 'd4-release-form',
              on: { submit: (ev) => void handleSubmitServerReceipt(ev) },
            },
            el(
              'label',
              { className: 'd4-release-field', attrs: { for: 'd4-call-week' } },
              el('span', { text: 'Target release cutoff' }),
              targetWeekSelect,
            ),
            el(
              'div',
              { className: 'd4-release-field-row' },
              el(
                'label',
                { className: 'd4-release-field', attrs: { for: 'd4-call-point' } },
                el('span', { text: 'Point (Bcf)' }),
                pointInput,
              ),
              el(
                'label',
                { className: 'd4-release-field', attrs: { for: 'd4-call-low' } },
                el('span', { text: 'Low (10%)' }),
                lowInput,
              ),
              el(
                'label',
                { className: 'd4-release-field', attrs: { for: 'd4-call-high' } },
                el('span', { text: 'High (90%)' }),
                highInput,
              ),
            ),
            el(
              'label',
              { className: 'd4-release-field', attrs: { for: 'd4-call-note' } },
              el('span', { text: 'Note (optional)' }),
              noteInput,
            ),
            el(
              'div',
              { className: 'd4-release-form__buttons' },
              lockServerBtn,
              saveLocalBtn,
            ),
            el('p', {
              className: 'd4-release-disclosure',
              text:
                'Server receipt proves pre-cutoff arrival to D4DA; independent RFC-3161/log timestamp is optional for third-party verification. Local notes remain personal.',
            }),
          ),
          receiptStatusEl,
        ),
      ),

      // Collapsible Provenance & Vintage Integrity drawer
      el(
        'details',
        { className: 'd4-card d4-release-provenance' },
        el('summary', {
          className: 'd4-release-provenance__summary',
          text: 'Vintage integrity, source receipts & archive import',
        }),
        provenanceGridEl,
        el(
          'div',
          { className: 'd4-release-provenance__actions' },
          importArchiveBtn,
          archiveFileInput,
        ),
      ),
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
