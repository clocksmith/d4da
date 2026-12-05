/**
 * Clean single-task call entry form for the upcoming EIA release.
 * Only requires one number (point Bcf); range and private note sit inside an optional toggle.
 */

import { el, setText } from '../../../vanilla/dom/dom';
import { createContentCard } from '../../../vanilla/ui/surfaces';
import type { CanonicalReleaseSlot } from '../types';
import { formatSignedBcf } from './format';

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
}) {
  const inlineErrorEl = el('div', {
    className: 'd4-release-form-error',
    attrs: { role: 'alert', hidden: true },
  });

  function setError(message: string | null): void {
    if (!message) {
      inlineErrorEl.hidden = true;
      setText(inlineErrorEl, '');
    } else {
      inlineErrorEl.hidden = false;
      setText(inlineErrorEl, message);
    }
  }

  const pointInput = el('input', {
    className: 'd4-input d4-release-point-input',
    attrs: {
      id: 'd4-call-point',
      type: 'number',
      step: '0.1',
      placeholder: 'e.g. -45',
      required: true,
      inputmode: 'decimal',
    },
    on: {
      input: () => {
        setError(null);
        updateRangePlaceholders();
      },
    },
  });

  const lowInput = el('input', {
    className: 'd4-input d4-release-input-num',
    attrs: {
      id: 'd4-call-low',
      type: 'number',
      step: '0.1',
      placeholder: 'Auto (call - 8)',
      inputmode: 'decimal',
    },
    on: { input: () => setError(null) },
  });

  const highInput = el('input', {
    className: 'd4-input d4-release-input-num',
    attrs: {
      id: 'd4-call-high',
      type: 'number',
      step: '0.1',
      placeholder: 'Auto (call + 8)',
      inputmode: 'decimal',
    },
    on: { input: () => setError(null) },
  });

  function updateRangePlaceholders(): void {
    const raw = pointInput.value.trim();
    const val = raw === '' ? Number.NaN : Number(raw);
    if (Number.isFinite(val)) {
      const autoLow = Math.round((val - 8) * 10) / 10;
      const autoHigh = Math.round((val + 8) * 10) / 10;
      lowInput.placeholder = `Auto (${formatSignedBcf(autoLow)})`;
      highInput.placeholder = `Auto (${formatSignedBcf(autoHigh)})`;
    } else {
      lowInput.placeholder = 'Auto (call - 8)';
      highInput.placeholder = 'Auto (call + 8)';
    }
  }

  const noteInput = el('input', {
    className: 'd4-input',
    attrs: {
      id: 'd4-call-note',
      type: 'text',
      maxlength: '280',
      placeholder: 'Why? Stays on this device only',
    },
  });

  const optionalSummaryEl = el('summary', {
    className: 'd4-release-optional__summary',
    text: '+ Add 80% range & private note',
  });

  const optionalDetailsEl = el(
    'details',
    {
      className: 'd4-release-optional',
      on: {
        toggle: () => {
          setText(
            optionalSummaryEl,
            optionalDetailsEl.open
              ? '− Hide 80% range & private note'
              : '+ Add 80% range & private note',
          );
        },
      },
    },
    optionalSummaryEl,
    el(
      'div',
      { className: 'd4-release-optional__body' },
      el(
        'div',
        { className: 'd4-release-field-row' },
        el(
          'label',
          { className: 'd4-release-field', attrs: { for: 'd4-call-low' } },
          el('span', { className: 'd4-release-field__label', text: 'Low (10%)' }),
          lowInput,
        ),
        el(
          'label',
          { className: 'd4-release-field', attrs: { for: 'd4-call-high' } },
          el('span', { className: 'd4-release-field__label', text: 'High (90%)' }),
          highInput,
        ),
      ),
      el(
        'label',
        { className: 'd4-release-field', attrs: { for: 'd4-call-note' } },
        el('span', {
          className: 'd4-release-field__label',
          text: 'Private note (stays on this device)',
        }),
        noteInput,
      ),
    ),
  );

  const submitBtn = el('button', {
    className: 'd4-btn d4-btn--primary d4-release-submit-btn',
    text: 'Lock call & get permanent link',
    attrs: { type: 'submit' },
  });

  const timePart = options.schedule.displayEt.split('·')[1]?.trim() || '10:30 AM EST';

  function readDraft(): CallDraft {
    const rawPoint = pointInput.value.trim();
    const point = rawPoint === '' ? Number.NaN : Number(rawPoint);
    const rawLow = lowInput.value.trim();
    const rawHigh = highInput.value.trim();
    const low = rawLow === '' && Number.isFinite(point) ? Math.round((point - 8) * 10) / 10 : Number(rawLow);
    const high = rawHigh === '' && Number.isFinite(point) ? Math.round((point + 8) * 10) / 10 : Number(rawHigh);
    return {
      seriesId: 'eia-natgas',
      targetWeek: options.schedule.targetWeek,
      releaseCutoffAt: options.schedule.releaseCutoffAt,
      point,
      low,
      high,
      note: noteInput.value,
    };
  }

  const formEl = el(
    'form',
    {
      className: 'd4-release-form',
      attrs: { novalidate: true },
      on: {
        submit: (ev) => {
          ev.preventDefault();
          const draft = readDraft();
          if (!Number.isFinite(draft.point)) {
            setError('Enter your expected weekly change in Bcf (for example, -45).');
            pointInput.focus();
            return;
          }
          if (
            !Number.isFinite(draft.low) ||
            !Number.isFinite(draft.high) ||
            draft.low > draft.point ||
            draft.point > draft.high
          ) {
            optionalDetailsEl.open = true;
            setError(
              'Check your 80% range: Low must be at or below your call, and High at or above it.',
            );
            return;
          }
          setError(null);
          options.onSubmitServer(draft);
        },
      },
    },
    el(
      'div',
      { className: 'd4-release-field' },
      el(
        'div',
        { className: 'd4-release-field__head' },
        el('label', {
          className: 'd4-release-field__label',
          text: `Your call for Wk ${options.schedule.targetWeek} (Bcf)`,
          attrs: { for: 'd4-call-point' },
        }),
        el('span', {
          className: 'd4-release-field__hint',
          text: 'Negative = draw, positive = build',
        }),
      ),
      pointInput,
    ),
    optionalDetailsEl,
    inlineErrorEl,
    submitBtn,
    el('p', {
      className: 'd4-release-disclosure',
      text: `Timestamped on the server before ${timePart}. Your note never leaves this device.`,
    }),
  );

  const element = createContentCard({
    className: 'd4-release-form-card',
    children: [formEl],
  });

  function update(input: { busy: boolean }): void {
    submitBtn.disabled = input.busy;
    submitBtn.textContent = input.busy ? 'Locking call...' : 'Lock call & get permanent link';
  }

  return { element, update, setError };
}
