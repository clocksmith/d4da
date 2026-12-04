/**
 * Pre-release call form & receipt verification panel view module.
 * Uses canonical America/New_York EIA calendar cutoffs and differentiates server receipts
 * from personal local notes.
 */

import { el, setChildren } from '../../../vanilla/dom/dom';
import { createActionButton } from '../../../vanilla/ui/controls';
import { canonicalReleaseCutoff } from '../eia-calendar';
import type { CanonicalReleaseSlot, StoredCallRecord } from '../types';
import { formatSignedBcf, proofBadgeMeta } from './format';

export interface CallDraft {
  readonly seriesId: 'eia-natgas';
  readonly targetWeek: string;
  readonly releaseCutoffAt: string;
  readonly point: number;
  readonly low: number;
  readonly high: number;
  readonly note: string;
}

export function createCallFormPanel(options: {
  schedule: CanonicalReleaseSlot;
  onSubmitServer: (draft: CallDraft) => void;
  onSaveLocal: (draft: CallDraft) => void;
}) {
  const pastSlot = canonicalReleaseCutoff('eia-natgas', '2026-08-28');

  const targetWeekSelect = el('select', {
    className: 'd4-release-select',
    attrs: { id: 'd4-call-week' },
  });
  const upcomingOpt = el('option', {
    text: `Wk ${options.schedule.targetWeek} · open until ${options.schedule.displayEt}${options.schedule.holidayNote ? ' (Holiday)' : ''}`,
    attrs: { value: 'upcoming' },
  });
  const pastOpt = el('option', {
    text: `Wk ${pastSlot.targetWeek} · cutoff passed (${pastSlot.displayEt})`,
    attrs: { value: 'past' },
  });
  setChildren(targetWeekSelect, [upcomingOpt, pastOpt]);

  const pointInput = el('input', {
    className: 'd4-input d4-release-input-num',
    attrs: { id: 'd4-call-point', type: 'number', step: '0.1', value: '28', required: true },
  });
  const lowInput = el('input', {
    className: 'd4-input d4-release-input-num',
    attrs: { id: 'd4-call-low', type: 'number', step: '0.1', value: '20', required: true },
  });
  const highInput = el('input', {
    className: 'd4-input d4-release-input-num',
    attrs: { id: 'd4-call-high', type: 'number', step: '0.1', value: '36', required: true },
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
    onClick: () => options.onSaveLocal(readDraft()),
  });

  const receiptStatusEl = el('div', { className: 'd4-release-receipt-box' });
  let currentCall: StoredCallRecord | null = null;

  const downloadReceiptBtn = createActionButton({
    label: 'Download receipt JSON',
    variant: 'ghost',
    size: 'sm',
    onClick: () => {
      if (!currentCall) return;
      const blob = new Blob([JSON.stringify(currentCall, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `d4da-call-${currentCall.id}.json`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
  });

  function readDraft(): CallDraft {
    const slot = targetWeekSelect.value === 'upcoming' ? options.schedule : pastSlot;
    return {
      seriesId: 'eia-natgas',
      targetWeek: slot.targetWeek,
      releaseCutoffAt: slot.releaseCutoffAt,
      point: Number(pointInput.value),
      low: Number(lowInput.value),
      high: Number(highInput.value),
      note: noteInput.value,
    };
  }

  const element = el(
    'article',
    { className: 'd4-card d4-release-panel' },
    el(
      'div',
      { className: 'd4-release-panel__head' },
      el('h2', { className: 'd4-section-title', text: 'Lock a pre-release call' }),
      el('span', { className: 'd4-text-dim d4-mono', text: 'Scored vs 1st print' }),
    ),
    el(
      'form',
      {
        className: 'd4-release-form',
        on: {
          submit: (ev) => {
            ev.preventDefault();
            options.onSubmitServer(readDraft());
          },
        },
      },
      el(
        'label',
        { className: 'd4-release-field', attrs: { for: 'd4-call-week' } },
        el('span', { text: 'Target release cutoff (America/New_York)' }),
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
        el('span', { text: 'Private rationale (local only · salted hash committed)' }),
        noteInput,
      ),
      el('div', { className: 'd4-release-form__buttons' }, lockServerBtn, saveLocalBtn),
      el('p', {
        className: 'd4-release-disclosure',
        text:
          'Server receipt enforces canonical ET release cutoff without uploading your rationale or identity; only a salted hash of your note is committed.',
      }),
    ),
    receiptStatusEl,
  );

  function update(input: { call: StoredCallRecord | null; busy: boolean }): void {
    currentCall = input.call;
    lockServerBtn.disabled = input.busy;
    lockServerBtn.textContent = input.busy ? 'Locking receipt...' : 'Lock with server receipt';

    if (!input.call) {
      setChildren(receiptStatusEl, []);
      return;
    }

    const proofMeta = proofBadgeMeta(input.call);
    const details: string[] = [
      `Target Wk ${input.call.payload.targetWeek}`,
      `Call ${formatSignedBcf(input.call.payload.point)} [${formatSignedBcf(input.call.payload.low)}, ${formatSignedBcf(input.call.payload.high)}]`,
    ];
    if (input.call.receipt) {
      details.push(`Server arrival ${input.call.receipt.payload.receivedAt}`);
      details.push(`Cutoff ${input.call.receipt.payload.releaseCutoffAt}`);
      details.push(`ID ${input.call.id}`);
    } else {
      details.push(input.call.proofSummary);
    }

    const noteDisplay = input.call.localNote
      ? el('div', {
          className: 'd4-text-muted',
          text: `Private rationale (local only): "${input.call.localNote}"`,
        })
      : input.call.payload.noteCommitment
        ? el('div', {
            className: 'd4-text-muted d4-mono',
            text: `Committed private rationale: ${input.call.payload.noteCommitment.slice(0, 22)}...`,
          })
        : input.call.payload.note
          ? el('div', { className: 'd4-text-muted', text: `Note: "${input.call.payload.note}"` })
          : null;

    setChildren(receiptStatusEl, [
      el('div', { className: 'd4-release-receipt-box__title', text: proofMeta.label }),
      el('div', {
        className: 'd4-release-receipt-box__body d4-mono',
        text: details.join(' · '),
      }),
      noteDisplay,
      el('div', { className: 'd4-release-receipt-box__actions' }, downloadReceiptBtn),
    ]);
  }

  return { element, update };
}
