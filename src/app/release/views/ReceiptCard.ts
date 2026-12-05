/**
 * Focused verdict & receipt card for an active call or shared `?call=` link.
 * Separates user call, release cutoff / EIA first print, and device-only private note.
 */

import { el, setChildren, setText } from '../../../vanilla/dom/dom';
import type { Scope } from '../../../vanilla/dom/lifecycle';
import { createActionButton, createCopyLinkButton } from '../../../vanilla/ui/controls';
import { createActionGroup, createContentCard } from '../../../vanilla/ui/surfaces';
import { canonicalReleaseCutoff, formatCountdown } from '../eia-calendar';
import type {
  CanonicalReleaseSlot,
  FirstPrintScore,
  StoredCallRecord,
  VintageSnapshot,
} from '../types';
import { formatSignedBcf } from './format';

export interface ReceiptCardInput {
  readonly call: StoredCallRecord | null;
  readonly score: FirstPrintScore | null;
  readonly firstObserved: { value: number; capturedAt: string } | null;
  readonly nowVintage: VintageSnapshot;
  readonly schedule: CanonicalReleaseSlot;
  readonly loading: boolean;
}

function statusBadge(
  call: StoredCallRecord,
  score: FirstPrintScore | null,
  pastCutoff: boolean,
  hasObservation: boolean,
): { label: string; className: string } {
  if (call.proofTier === 'local-note') {
    return { label: 'LOCAL NOTE · THIS DEVICE', className: 'd4-badge d4-badge--warning' };
  }
  if (score) {
    return { label: 'SCORED VS. RELEASE CAPTURE', className: 'd4-badge d4-badge--success' };
  }
  if (hasObservation) {
    return { label: 'FIRST OBSERVED · UNSCORED', className: 'd4-badge d4-badge--warning' };
  }
  if (pastCutoff) {
    return { label: 'AWAITING EIA PRINT', className: 'd4-badge d4-badge--warning' };
  }
  return { label: 'LOCKED BEFORE CUTOFF', className: 'd4-badge d4-badge--cyan' };
}

export function createReceiptCard(options: {
  scope: Scope;
  getShareUrl: () => string;
  onNewCall: () => void;
}) {
  const badgeEl = el('span', { className: 'd4-badge d4-badge--neutral' });
  const weekTagEl = el('span', { className: 'd4-release-verdict__week d4-mono' });

  const callValueEl = el('div', { className: 'd4-release-verdict__num' });
  const callRangeEl = el('div', { className: 'd4-release-verdict__sub' });

  const printLabelEl = el('div', { className: 'd4-release-verdict__label' });
  const printValueEl = el('div', { className: 'd4-release-verdict__num' });
  const printMetaEl = el('div', { className: 'd4-release-verdict__sub' });

  const noteBoxEl = el('div', { className: 'd4-release-note-strip' });

  const copyLinkBtn = createCopyLinkButton(options.scope, options.getShareUrl, {
    label: 'Copy permanent link',
    copiedLabel: 'Copied link',
    variant: 'primary',
    size: 'md',
  });
  const newCallBtn = createActionButton({
    label: 'Make another call',
    variant: 'ghost',
    onClick: options.onNewCall,
  });
  const actionsEl = createActionGroup([copyLinkBtn, newCallBtn]);

  const loadingEl = el('div', {
    className: 'd4-release-loading-row',
    text: 'Verifying server receipt...',
  });

  const bodyEl = el(
    'div',
    { className: 'd4-release-verdict-body' },
    el(
      'div',
      { className: 'd4-release-verdict__head' },
      badgeEl,
      weekTagEl,
    ),
    el(
      'div',
      { className: 'd4-release-verdict-grid' },
      el(
        'div',
        { className: 'd4-release-verdict__col' },
        el('div', { className: 'd4-release-verdict__label', text: 'Your call' }),
        callValueEl,
        callRangeEl,
      ),
      el(
        'div',
        { className: 'd4-release-verdict__col' },
        printLabelEl,
        printValueEl,
        printMetaEl,
      ),
    ),
    noteBoxEl,
    actionsEl,
  );

  const element = createContentCard({
    className: 'd4-release-verdict-card',
    children: [loadingEl, bodyEl],
  });

  function update(input: ReceiptCardInput): void {
    loadingEl.hidden = !input.loading;
    bodyEl.hidden = input.loading || !input.call;
    if (input.loading || !input.call) return;

    const { call, score, firstObserved, nowVintage, schedule } = input;
    let slot = schedule;
    try {
      slot = canonicalReleaseCutoff(call.payload.seriesId, call.payload.targetWeek);
    } catch {
      // Fall back to active upcoming slot
    }
    const pastCutoff = Date.now() >= Date.parse(slot.releaseCutoffAt);
    const badge = statusBadge(call, score, pastCutoff, Boolean(firstObserved));
    badgeEl.className = badge.className;
    setText(badgeEl, badge.label);
    setText(weekTagEl, `Wk ${call.payload.targetWeek}`);

    setText(callValueEl, `${formatSignedBcf(call.payload.point)} Bcf`);
    setText(
      callRangeEl,
      `80% range: ${formatSignedBcf(call.payload.low)} to ${formatSignedBcf(call.payload.high)} Bcf`,
    );

    const latestObs =
      nowVintage.origin !== 'specimen'
        ? nowVintage.observations[nowVintage.observations.length - 1]
        : undefined;
    if (score) {
      setText(printLabelEl, 'EIA release capture');
      setText(printValueEl, `${formatSignedBcf(score.firstPrint)} Bcf`);
      const bandText = score.covered ? 'Inside 80% range' : 'Outside 80% range';
      const revText =
        score.revisionDelta !== 0
          ? `Revised to ${formatSignedBcf(score.latestValue)} Bcf`
          : 'No later revisions';
      setText(
        printMetaEl,
        `Off by ${formatSignedBcf(score.error)} Bcf · ${bandText} · ${revText}`,
      );
    } else if (firstObserved) {
      setText(printLabelEl, 'EIA first observed');
      setText(printValueEl, `${formatSignedBcf(firstObserved.value)} Bcf`);
      const observedAt = new Date(firstObserved.capturedAt).toLocaleString('en-US', {
        timeZone: 'America/New_York', dateStyle: 'medium', timeStyle: 'short',
      });
      setText(printMetaEl, `Observed ${observedAt} ET · Original release not verified; no score`);
    } else if (pastCutoff) {
      setText(printLabelEl, 'EIA first print');
      setText(printValueEl, 'Waiting...');
      const context = latestObs
        ? ` · Latest prior ${formatSignedBcf(latestObs.value)} Bcf (Wk ${latestObs.weekEnding})`
        : '';
      setText(printMetaEl, `Cutoff passed · Awaiting Wk ${call.payload.targetWeek}${context}`);
    } else {
      const datePart = slot.displayEt.split('·')[0]?.trim() || slot.displayEt;
      const timePart = slot.displayEt.split('·')[1]?.trim() || '10:30 AM EST';
      const countdown = formatCountdown(slot.releaseCutoffAt);
      const context = latestObs
        ? ` · Last print ${formatSignedBcf(latestObs.value)} Bcf (Wk ${latestObs.weekEnding})`
        : '';
      setText(printLabelEl, 'Prints');
      setText(printValueEl, datePart);
      setText(printMetaEl, `${timePart} · In ${countdown}${context}`);
    }

    if (call.localNote) {
      noteBoxEl.hidden = false;
      setChildren(noteBoxEl, [
        el('span', { className: 'd4-release-note-strip__label', text: 'Private note (only on this device): ' }),
        el('span', { className: 'd4-release-note-strip__text', text: `"${call.localNote}"` }),
      ]);
    } else if (call.payload.noteCommitment) {
      noteBoxEl.hidden = false;
      setChildren(noteBoxEl, [
        el('span', {
          className: 'd4-release-note-strip__label',
          text: 'Private note kept private on author device.',
        }),
      ]);
    } else if (call.payload.note) {
      noteBoxEl.hidden = false;
      setChildren(noteBoxEl, [
        el('span', { className: 'd4-release-note-strip__label', text: 'Note: ' }),
        el('span', { className: 'd4-release-note-strip__text', text: `"${call.payload.note}"` }),
      ]);
    } else {
      noteBoxEl.hidden = true;
      setChildren(noteBoxEl, []);
    }

    copyLinkBtn.hidden = call.proofTier !== 'server-receipt';
  }

  return { element, update };
}
