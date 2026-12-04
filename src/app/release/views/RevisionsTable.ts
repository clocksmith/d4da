/**
 * Revisions diff table view module: displays prior numbers that shifted between
 * "As known then" and "Now", supporting keyboard and pointer row pinning.
 */

import { el, keyedList, setText } from '../../../vanilla/dom/dom';
import { signal, type Scope } from '../../../vanilla/dom/lifecycle';
import type { RevisionDelta, VintageDiff, VintageSnapshot } from '../types';
import { formatSignedBcf } from './format';

export function createRevisionsTable(options: {
  scope: Scope;
  initialDiff: VintageDiff;
  onTogglePin: (weekEnding: string) => void;
}) {
  const revisionsBodyEl = el('tbody');
  const revisionsSig = signal<readonly RevisionDelta[]>(options.initialDiff.revised);
  const newPrintsSummaryEl = el('div', { className: 'd4-release-new-prints' });
  let currentPinned: string | null = null;

  keyedList(
    revisionsBodyEl,
    options.scope,
    revisionsSig,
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
            click: () => options.onTogglePin(currentRow.weekEnding),
            keydown: (ev) => {
              if (ev.key === 'Enter' || ev.key === ' ') {
                ev.preventDefault();
                options.onTogglePin(currentRow.weekEnding);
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
          tr.classList.toggle('is-pinned', currentPinned === nextRow.weekEnding);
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

  const element = el(
    'article',
    { className: 'd4-card d4-release-panel' },
    el(
      'div',
      { className: 'd4-release-panel__head' },
      el('h2', { className: 'd4-section-title', text: 'Prior numbers that shifted' }),
      el('span', { className: 'd4-text-dim d4-mono', text: 'Click row to pin on chart' }),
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
  );

  function update(input: {
    diff: VintageDiff;
    thenVintage: VintageSnapshot;
    pinnedWeek: string | null;
  }): void {
    currentPinned = input.pinnedWeek;
    revisionsSig.set(input.diff.revised);
    for (const rowEl of revisionsBodyEl.querySelectorAll('tr.d4-release-rev-row')) {
      const week = rowEl.firstElementChild?.textContent;
      rowEl.classList.toggle('is-pinned', week === input.pinnedWeek);
    }
    setText(
      newPrintsSummaryEl,
      input.diff.added.length > 0
        ? `New prints since ${input.thenVintage.releaseDate}: ${input.diff.added
            .map((o) => `${o.weekEnding} (${formatSignedBcf(o.value)})`)
            .join(' · ')}`
        : `Unchanged weeks shared: ${input.diff.unchangedCount}`,
    );
  }

  return { element, update };
}
