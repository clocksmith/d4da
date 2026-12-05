/**
 * Chart panel view module: vintage pickers, Blink/Auto/Overlay controls,
 * time range switcher, Refresh EIA action, scrubbed HUD, and ReleaseChart surface.
 */

import { DiagnosticsLog } from '../../../vanilla/core/diagnostics';
import { el, setChildren, setText } from '../../../vanilla/dom/dom';
import type { Scope } from '../../../vanilla/dom/lifecycle';
import { createActionButton, createSegmentedControl } from '../../../vanilla/ui/controls';
import { ReleaseChart, type BlinkMode, type ChartScrubPoint } from '../ReleaseChart';
import type {
  FirstPrintScore,
  RangeWindow,
  StoredCallRecord,
  VintageDiff,
  VintageSnapshot,
} from '../types';
import { formatSignedBcf } from './format';

export interface ChartPanelUpdate {
  readonly vintages: readonly VintageSnapshot[];
  readonly nowVintage: VintageSnapshot;
  readonly thenVintage: VintageSnapshot;
  readonly contextSpine: VintageSnapshot | null;
  readonly diff: VintageDiff;
  readonly call: StoredCallRecord | null;
  readonly score: FirstPrintScore | null;
  readonly range: RangeWindow;
  readonly blinkMode: BlinkMode;
  readonly autoBlink: boolean;
  readonly pinnedWeek: string | null;
  readonly refreshBusy: boolean;
}

export function createChartPanel(options: {
  scope: Scope;
  diagnostics: DiagnosticsLog;
  initialState: ChartPanelUpdate;
  onSelectNow: (id: string) => void;
  onSelectCompare: (id: string) => void;
  onToggleBlink: () => void;
  onToggleAutoBlink: () => void;
  onToggleOverlay: () => void;
  onSelectRange: (range: RangeWindow) => void;
  onRefreshEia: () => void;
  onPinWeek: (week: string | null) => void;
}) {
  let current = options.initialState;

  const nowSelect = el('select', {
    className: 'd4-release-select',
    attrs: { 'aria-label': 'Now edition' },
    on: { change: () => options.onSelectNow(nowSelect.value) },
  });

  const compareSelect = el('select', {
    className: 'd4-release-select',
    attrs: { 'aria-label': 'As known then edition' },
    on: { change: () => options.onSelectCompare(compareSelect.value) },
  });

  const blinkBtn = createActionButton({
    label: 'Blink',
    size: 'sm',
    title: 'Hold Space or click to toggle between Now and As known then',
    onClick: options.onToggleBlink,
  });
  blinkBtn.appendChild(el('span', { className: 'd4-desktop-only', text: ' (Space)' }));

  const overlayBtn = createActionButton({
    label: 'Overlay Δ',
    variant: 'ghost',
    size: 'sm',
    title: 'Show Now, As known then, and amber revision stems together (D)',
    onClick: options.onToggleOverlay,
  });

  const rangeControl = createSegmentedControl<RangeWindow>({
    ariaLabel: 'Chart time window',
    initial: options.initialState.range,
    choices: [
      { value: '12w', label: '12W' },
      { value: '26w', label: '26W' },
      { value: '1y', label: '1Y' },
      { value: 'all', label: 'ALL' },
    ],
    onSelect: options.onSelectRange,
  });

  const refreshEiaBtn = createActionButton({
    label: 'Refresh EIA',
    variant: 'ghost',
    size: 'sm',
    title: 'Capture latest EIA Lower 48 release bytes into server archive',
    onClick: options.onRefreshEia,
  });

  const scrubWeekEl = el('span', { className: 'd4-release-hud__week' });
  const scrubThenEl = el('span', { className: 'd4-release-hud__then' });
  const scrubNowEl = el('span', { className: 'd4-release-hud__now' });
  const scrubDeltaEl = el('span', { className: 'd4-release-hud__delta' });
  const scrubCallEl = el('span', { className: 'd4-release-hud__call' });
  const clearPinBtn = createActionButton({
    label: 'Unpin',
    variant: 'ghost',
    size: 'sm',
    onClick: () => options.onPinWeek(null),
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

  function renderScrubPoint(pt: ChartScrubPoint | null): void {
    if (!pt) {
      const { nowVintage, thenVintage, diff } = current;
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
      setChildren(scrubCallEl, [
        el('span', { className: 'd4-desktop-only', text: 'Hover or ←/→ step · Click to pin week' }),
        el('span', { className: 'd4-touch-only', text: 'Tap chart to inspect week' }),
      ]);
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

  const canvasEl = el('canvas', {
    className: 'd4-release-canvas',
    attrs: {
      role: 'img',
      'aria-label':
        'EIA Lower 48 natural gas storage point-in-time blink comparison chart',
    },
  });
  const canvasWrapEl = el('div', { className: 'd4-release-canvas-wrap' }, canvasEl);

  const chart = new ReleaseChart({
    canvas: canvasEl,
    scope: options.scope,
    diagnostics: options.diagnostics,
    initialState: {
      nowVintage: current.nowVintage,
      thenVintage: current.thenVintage,
      contextSpine: current.contextSpine,
      call: current.call,
      score: current.score,
      range: current.range,
      blinkMode: current.blinkMode,
      pinnedWeek: current.pinnedWeek,
    },
    onScrub: renderScrubPoint,
    onPinWeek: options.onPinWeek,
  });

  const element = el(
    'section',
    {
      className: 'd4-card d4-release-chart-card',
      attrs: { 'aria-label': 'Point-in-time blink comparison' },
    },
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
        overlayBtn,
        rangeControl.element,
        refreshEiaBtn,
      ),
    ),
    scrubHudEl,
    canvasWrapEl,
  );

  let lastVintagesRef: readonly VintageSnapshot[] | null = null;
  let lastNowId = '';
  let lastCompareId = '';

  function update(next: ChartPanelUpdate): void {
    current = next;
    if (
      lastVintagesRef !== next.vintages ||
      lastNowId !== next.nowVintage.id ||
      lastCompareId !== next.thenVintage.id
    ) {
      lastVintagesRef = next.vintages;
      lastNowId = next.nowVintage.id;
      lastCompareId = next.thenVintage.id;

      const buildOptions = (select: HTMLSelectElement, selectedId: string) => {
        setChildren(
          select,
          next.vintages.map((v) =>
            el('option', {
              text: v.label,
              attrs: { value: v.id, selected: v.id === selectedId ? true : null },
            }),
          ),
        );
        select.value = selectedId;
      };
      buildOptions(nowSelect, next.nowVintage.id);
      buildOptions(compareSelect, next.thenVintage.id);
    }

    blinkBtn.classList.toggle('d4-btn--primary', next.blinkMode === 'then');
    blinkBtn.setAttribute('aria-pressed', next.blinkMode === 'then' ? 'true' : 'false');
    overlayBtn.classList.toggle('d4-btn--primary', next.blinkMode === 'overlay');
    overlayBtn.setAttribute('aria-pressed', next.blinkMode === 'overlay' ? 'true' : 'false');
    rangeControl.setActive(next.range);
    refreshEiaBtn.disabled = next.refreshBusy;
    refreshEiaBtn.textContent = next.refreshBusy ? 'Refreshing...' : 'Refresh EIA';

    drawChart();
  }

  function drawChart(): void {
    chart.setState({
      nowVintage: current.nowVintage,
      thenVintage: current.thenVintage,
      contextSpine: current.contextSpine,
      call: current.call,
      score: current.score,
      range: current.range,
      blinkMode: current.blinkMode,
      pinnedWeek: current.pinnedWeek,
    });
  }

  return {
    element,
    update,
    redraw: () => {
      window.requestAnimationFrame(() => drawChart());
    },
    stepScrub: (dir: -1 | 1) => chart.stepScrub(dir),
  };
}
