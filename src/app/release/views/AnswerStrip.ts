/**
 * Mode-aware 3-card Answer Strip for the D4DA Release Workbench.
 * Distinguishes pending calls (upcoming ET cutoff), settled calls (scored vs 1st print),
 * and browse state without pairing mismatched dates.
 */

import { el, setText } from '../../../vanilla/dom/dom';
import { createActionButton } from '../../../vanilla/ui/controls';
import { canonicalReleaseCutoff, formatCountdown } from '../eia-calendar';
import type {
  CanonicalReleaseSlot,
  FirstPrintScore,
  StoredCallRecord,
  VintageDiff,
  VintageSnapshot,
} from '../types';
import { formatSignedBcf, originBadgeMeta, proofBadgeMeta } from './format';

export interface AnswerStripInput {
  readonly nowVintage: VintageSnapshot;
  readonly thenVintage: VintageSnapshot;
  readonly diff: VintageDiff;
  readonly call: StoredCallRecord | null;
  readonly score: FirstPrintScore | null;
  readonly schedule: CanonicalReleaseSlot;
}

export function createAnswerStrip(options: { onQuickBlink: () => void }) {
  const card1TitleEl = el('span', { className: 'd4-section-title' });
  const card1BadgeEl = el('span', { className: 'd4-badge d4-badge--neutral' });
  const card1ValueEl = el('div', { className: 'd4-release-kpi__value' });
  const card1MetaEl = el('div', { className: 'd4-release-kpi__meta' });

  const card2TitleEl = el('span', { className: 'd4-section-title' });
  const card2BadgeEl = el('span', { className: 'd4-badge d4-badge--neutral' });
  const card2ValueEl = el('div', { className: 'd4-release-kpi__value' });
  const card2MetaEl = el('div', { className: 'd4-release-kpi__meta' });

  const card3TitleEl = el('span', { className: 'd4-section-title' });
  const card3ValueEl = el('div', { className: 'd4-release-kpi__value' });
  const card3MetaEl = el('div', { className: 'd4-release-kpi__meta' });
  const quickBlinkBtn = createActionButton({
    label: 'Blink Δ',
    variant: 'ghost',
    size: 'sm',
    title: 'Toggle As known then view (Space)',
    onClick: options.onQuickBlink,
  });

  const element = el(
    'section',
    { className: 'd4-release-answers', attrs: { 'aria-label': 'Release summary' } },
    el(
      'article',
      { className: 'd4-card d4-release-kpi' },
      el('div', { className: 'd4-release-kpi__head' }, card1TitleEl, card1BadgeEl),
      card1ValueEl,
      card1MetaEl,
    ),
    el(
      'article',
      { className: 'd4-card d4-release-kpi' },
      el('div', { className: 'd4-release-kpi__head' }, card2TitleEl, card2BadgeEl),
      card2ValueEl,
      card2MetaEl,
    ),
    el(
      'article',
      { className: 'd4-card d4-release-kpi' },
      el('div', { className: 'd4-release-kpi__head' }, card3TitleEl, quickBlinkBtn),
      card3ValueEl,
      card3MetaEl,
    ),
  );

  function update(input: AnswerStripInput): void {
    const { nowVintage, thenVintage, diff, call, score, schedule } = input;
    const latestObs = nowVintage.observations[nowVintage.observations.length - 1];
    const originMeta = originBadgeMeta(nowVintage);
    const proofMeta = proofBadgeMeta(call);

    if (call && !score) {
      // Pending call mode: do not pair an older specimen print beside the upcoming week as an answer
      let targetSlot = schedule;
      try {
        targetSlot = canonicalReleaseCutoff(call.payload.seriesId, call.payload.targetWeek);
      } catch {
        // Fallback to active schedule
      }
      const pastCutoff = Date.now() >= Date.parse(targetSlot.releaseCutoffAt);
      const latestContext = latestObs
        ? `Latest actual: ${formatSignedBcf(latestObs.value)} Bcf (Wk ${latestObs.weekEnding})`
        : 'No prior print loaded';

      setText(card1TitleEl, `Next print · Wk ${call.payload.targetWeek}`);
      card1ValueEl.className = 'd4-release-kpi__value d4-release-kpi__value--compact';
      setText(card1ValueEl, targetSlot.displayEt);
      if (pastCutoff) {
        card1BadgeEl.className = 'd4-badge d4-badge--warning';
        setText(card1BadgeEl, 'AWAITING PRINT');
        setText(
          card1MetaEl,
          `Cutoff passed · awaiting EIA print for Wk ${call.payload.targetWeek} · ${latestContext}`,
        );
      } else {
        const countdown = formatCountdown(targetSlot.releaseCutoffAt);
        card1BadgeEl.className = 'd4-badge d4-badge--cyan';
        setText(card1BadgeEl, 'PENDING RELEASE');
        setText(card1MetaEl, `In ${countdown} · ${latestContext}`);
      }

      setText(card2TitleEl, 'Your pending call');
      card2BadgeEl.className = proofMeta.className;
      setText(card2BadgeEl, proofMeta.label);
      card2ValueEl.className = 'd4-release-kpi__value';
      setText(card2ValueEl, `${formatSignedBcf(call.payload.point)} Bcf`);
      setText(
        card2MetaEl,
        `80% [${formatSignedBcf(call.payload.low)}, ${formatSignedBcf(call.payload.high)}] · Cutoff ${targetSlot.releaseCutoffAt.slice(0, 16).replace('T', ' ')}Z`,
      );

      setText(card3TitleEl, 'Prior revisions');
    } else if (call && score) {
      // Settled call mode: Card 1 answers exact targetWeek first print
      const revSuffix =
        score.revisionDelta !== 0
          ? ` · Revised to ${formatSignedBcf(score.latestValue)} (${formatSignedBcf(score.revisionDelta)})`
          : '';
      setText(card1TitleEl, `First print · Wk ${score.targetWeek}`);
      card1BadgeEl.className = originMeta.className;
      setText(card1BadgeEl, originMeta.label);
      card1ValueEl.className = 'd4-release-kpi__value';
      setText(card1ValueEl, `${formatSignedBcf(score.firstPrint)} Bcf`);
      setText(card1MetaEl, `Printed ${score.firstPrintReleaseDate}${revSuffix}`);

      setText(card2TitleEl, 'What you called');
      card2BadgeEl.className = proofMeta.className;
      setText(card2BadgeEl, proofMeta.label);
      card2ValueEl.className = 'd4-release-kpi__value';
      setText(
        card2ValueEl,
        `${formatSignedBcf(call.payload.point)} → ${formatSignedBcf(score.firstPrint)} Bcf`,
      );
      setText(
        card2MetaEl,
        `First-print Δ ${formatSignedBcf(score.error)} · ${score.covered ? 'inside 80% band' : 'outside band'}`,
      );

      setText(card3TitleEl, 'What shifted');
    } else {
      // Browse mode: latest print + next open cutoff + revisions
      setText(card1TitleEl, 'Latest print');
      card1BadgeEl.className = originMeta.className;
      setText(card1BadgeEl, originMeta.label);
      card1ValueEl.className = 'd4-release-kpi__value';
      setText(card1ValueEl, latestObs ? `${formatSignedBcf(latestObs.value)} Bcf` : '—');
      setText(
        card1MetaEl,
        latestObs
          ? `Wk ${latestObs.weekEnding} · ${nowVintage.releaseDate}`
          : nowVintage.releaseDate,
      );

      setText(card2TitleEl, 'Next cutoff');
      card2BadgeEl.className = 'd4-badge d4-badge--neutral';
      setText(card2BadgeEl, 'NO ACTIVE CALL');
      card2ValueEl.className = 'd4-release-kpi__value d4-release-kpi__value--compact';
      setText(card2ValueEl, schedule.displayEt);
      setText(
        card2MetaEl,
        `Wk ${schedule.targetWeek} · opens for ${formatCountdown(schedule.releaseCutoffAt)}`,
      );

      setText(card3TitleEl, 'What shifted');
    }

    const revCount = diff.revised.length;
    const maxDelta = diff.revised.reduce(
      (acc, item) => (Math.abs(item.delta) > Math.abs(acc) ? item.delta : acc),
      0,
    );
    setText(
      card3ValueEl,
      revCount === 0
        ? '0 shifted'
        : `${revCount} prior ${revCount === 1 ? 'week' : 'weeks'}`,
    );
    setText(
      card3MetaEl,
      revCount === 0
        ? `Since ${thenVintage.releaseDate}`
        : `Max shift ${formatSignedBcf(maxDelta)} Bcf since ${thenVintage.releaseDate}`,
    );
  }

  return { element, update };
}
