/**
 * Clean single-task call entry form for the upcoming EIA release.
 * Only requires one number (point Bcf); range and private note sit inside an optional toggle.
 */

import { el } from '../../../vanilla/dom/dom';
import { createContentCard } from '../../../vanilla/ui/surfaces';
import type { CanonicalReleaseSlot } from '../types';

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
  });

  const lowInput = el('input', {
    className: 'd4-input d4-release-input-num',
    attrs: {
      id: 'd4-call-low',
      type: 'number',
      step: '0.1',
      placeholder: 'Auto (-8)',
      inputmode: 'decimal',
    },
  });

  const highInput = el('input', {
    className: 'd4-input d4-release-input-num',
    attrs: {
      id: 'd4-call-high',
      type: 'number',
      step: '0.1',
      placeholder: 'Auto (+8)',
      inputmode: 'decimal',
    },
  });

  const noteInput = el('input', {
    className: 'd4-input',
    attrs: {
      id: 'd4-call-note',
      type: 'text',
      maxlength: '280',
      placeholder: 'Why? Stays on this device only',
    },
  });

  const submitBtn = el('button', {
    className: 'd4-btn d4-btn--primary d4-release-submit-btn',
    text: 'Lock call & get permanent link',
    attrs: { type: 'submit' },
  });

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
      on: {
        submit: (ev) => {
          ev.preventDefault();
          options.onSubmitServer(readDraft());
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
    el(
      'details',
      { className: 'd4-release-optional' },
      el('summary', {
        className: 'd4-release-optional__summary',
        text: '+ Add 80% range & private note',
      }),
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
    ),
    submitBtn,
    el('p', {
      className: 'd4-release-disclosure',
      text: 'Timestamped on the server before 10:30 AM ET. Your note never leaves this device.',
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

  return { element, update };
}
