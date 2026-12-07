import {
  el,
  keyedList,
  mount,
  setInputValue,
  type KeyedRow,
} from '../../vendor/vanilla-web-starter/dom/index.mjs';
import type { SignedRecord } from '../../lib/signed-record';
import { firstRetainedOutcomes } from '../../rooms/outcomes';
import { admittedReviews } from '../../rooms/review';
import { utcNow, type RoomService } from '../../rooms/room';
import type { ForecastReview, RoomState } from '../../rooms/types';
import {
  canSaveReview,
  createLatestGuard,
  findSupersededReview,
  findTargetStream,
  formatOutcomeLabel,
  reviewSessionKey,
  selectForecastOptions,
  selectOutcomeOptions,
  submitDefaultReview,
  type ForecastOption,
  type ReviewOutcome,
  type SubmitReviewParams,
} from './room-review-model';

export interface RoomReviewProps {
  readonly room: RoomState;
  readonly service: RoomService;
  readonly busy: boolean;
  readonly action: (label: string, work: (signal: AbortSignal) => Promise<void>) => Promise<void>;
  readonly loadOutcomes?: (room: RoomState, service: RoomService, target: string) => Promise<ReviewOutcome[]>;
  readonly submitReview?: (params: SubmitReviewParams) => Promise<void>;
}

export interface RoomReviewHandle {
  update(next: RoomReviewProps): void;
  unmount(): void;
}

function setText(node: Node, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error));

async function defaultLoadOutcomes(room: RoomState, service: RoomService, target: string): Promise<ReviewOutcome[]> {
  const rows: ReviewOutcome[] = [];
  for (const outcome of (await firstRetainedOutcomes(room, service.store, target, utcNow())).values()) {
    if (outcome.row.value !== null) {
      rows.push({
        version: outcome.versionHash,
        revision: outcome.row.id,
        time: outcome.row.eventTime,
        value: outcome.row.value,
        publishedAt: outcome.publishedAt,
      });
    }
  }
  return rows;
}

function optionRow(initial: { value: string; label: string }): KeyedRow<{ value: string; label: string }> {
  const node = el('option', { value: initial.value }, initial.label);
  return {
    element: node,
    update(next) {
      if (node.value !== next.value) node.value = next.value;
      setText(node, next.label);
    },
  };
}

function reviewCard(initial: SignedRecord<ForecastReview>): KeyedRow<SignedRecord<ForecastReview>> {
  const decisionEl = el('strong', null, initial.payload.decision);
  const metricsText = document.createTextNode('');
  const reasonText = document.createTextNode('');
  const hashEl = el('code', null, initial.recordHash);
  const element = el(
    'p',
    { dataset: { reviewHash: initial.recordHash } },
    decisionEl,
    metricsText,
    el('br'),
    reasonText,
    el('br'),
    hashEl,
  );
  const update = (next: SignedRecord<ForecastReview>) => {
    setText(decisionEl, next.payload.decision);
    setText(
      metricsText,
      ` · ${next.payload.evaluation} · absolute error ${next.payload.mae.toFixed(3)} · pinball ${next.payload.pinball.toFixed(3)}`,
    );
    setText(reasonText, next.payload.reason);
    setText(hashEl, next.recordHash);
  };
  update(initial);
  return { element, update };
}

export function mountRoomReview(container: HTMLElement, initial: RoomReviewProps): RoomReviewHandle {
  let currentProps = initial;
  let currentSessionKey = reviewSessionKey(initial.room.room.payload.id, initial.service.identity.keyId);
  let resultHash = '';
  let outcomeId = '';
  let decision: ForecastReview['decision'] = 'admitted';
  let evaluation: ForecastReview['evaluation'] = 'retrospective';
  let reason = '';
  let confirmed = false;
  let error = '';
  let submitting = false;
  let outcomes: ReviewOutcome[] = [];
  let mounted = true;
  const outcomesGuard = createLatestGuard();
  let lastOutcomeQuery: { recordHash: string; versionsLength: number; target: string | undefined; service: RoomService } | null = null;

  const summaryEl = el('summary');
  const introEl = el(
    'p',
    null,
    'Receiving a forecast does not admit it as evidence. Select its exact observed outcome, state your edition check, and retain a review.',
  );
  const errorEl = el('p', { attrs: { role: 'alert' }, hidden: true });

  const forecastSelect = el('select', { attrs: { 'aria-label': 'Forecast' }, required: true });
  const outcomeSelect = el('select', { attrs: { 'aria-label': 'Observed outcome' }, required: true });
  const decisionSelect = el(
    'select',
    { attrs: { 'aria-label': 'Decision' }, value: decision },
    el('option', { value: 'admitted' }, 'Admit for this scope'),
    el('option', { value: 'rejected' }, 'Reject'),
    el('option', { value: 'disputed' }, 'Dispute'),
    el('option', { value: 'revoked' }, 'Revoke an earlier review'),
  );
  const evaluationSelect = el(
    'select',
    { attrs: { 'aria-label': 'Evaluation' }, value: evaluation },
    el('option', { value: 'retrospective' }, 'Retrospective'),
    el('option', { value: 'prospective' }, 'Prospective: forecast preceded the outcome'),
  );
  const confirmedInput = el('input', { type: 'checkbox', checked: false });
  const reasonInput = el('textarea', { required: true, maxLength: 4096, rows: 3 });
  const expiryEl = el(
    'p',
    { className: 'room-muted' },
    'Reviews expire after 30 days. A later review of the same forecast period explicitly supersedes the earlier one. Every revision remains in the archive.',
  );
  const saveButton = el('button', null, 'Save review');

  const form = el(
    'form',
    null,
    el('label', null, 'Forecast', forecastSelect),
    el('label', null, 'Observed outcome', outcomeSelect),
    el('label', null, 'Decision', decisionSelect),
    el('label', null, 'Evaluation', evaluationSelect),
    el('label', null, confirmedInput, " I checked that this outcome edition satisfies the room's first-published rule"),
    el('label', null, 'Reason and evidence reference', reasonInput),
    expiryEl,
    saveButton,
  );

  const reviewsContainer = el('div', { dataset: { roomReviewsList: 'true' } });
  const detailsEl = el(
    'details',
    { className: 'room-review' },
    summaryEl,
    introEl,
    errorEl,
    form,
    reviewsContainer,
  );

  const forecastList = keyedList<{ value: string; label: string }>(forecastSelect, item => item.value, optionRow);
  const outcomeList = keyedList<{ value: string; label: string }>(outcomeSelect, item => item.value, optionRow);
  const reviewList = keyedList<SignedRecord<ForecastReview>>(reviewsContainer, review => review.recordHash, reviewCard);

  function syncControls(): void {
    const room = currentProps.room;
    const admittedCount = admittedReviews(room).length;
    setText(summaryEl, `Review outcomes · ${admittedCount} currently admitted`);

    errorEl.hidden = error === '';
    setText(errorEl, error);

    const forecastOptions: { value: string; label: string }[] = [
      { value: '', label: 'Choose a retained forecast' },
      ...selectForecastOptions(room).map((item: ForecastOption) => ({ value: item.hash, label: item.label })),
    ];
    forecastList.update(forecastOptions);
    if (forecastSelect.value !== resultHash) forecastSelect.value = resultHash;

    const matchingOutcomes = selectOutcomeOptions(room, resultHash, outcomes);
    const outcomeOptions: { value: string; label: string }[] = [
      {
        value: '',
        label: matchingOutcomes.length ? 'Choose the exact outcome edition' : 'No outcome observation for this forecast yet',
      },
      ...matchingOutcomes.map(item => ({ value: item.revision, label: formatOutcomeLabel(item) })),
    ];
    outcomeList.update(outcomeOptions);
    if (outcomeSelect.value !== outcomeId) outcomeSelect.value = outcomeId;

    if (decisionSelect.value !== decision) decisionSelect.value = decision;
    if (evaluationSelect.value !== evaluation) evaluationSelect.value = evaluation;
    if (confirmedInput.checked !== confirmed) confirmedInput.checked = confirmed;

    saveButton.disabled = !canSaveReview({
      room,
      accountKeyId: currentProps.service.identity.keyId,
      busy: currentProps.busy,
      submitting,
      outcomeId,
      decision,
      confirmed,
    });

    reviewList.update(room.reviews);
  }

  function refreshOutcomesIfNeeded(): void {
    const room = currentProps.room;
    const service = currentProps.service;
    const target = findTargetStream(room, resultHash);
    const sameQuery = lastOutcomeQuery !== null
      && lastOutcomeQuery.recordHash === room.room.recordHash
      && lastOutcomeQuery.versionsLength === room.versions.length
      && lastOutcomeQuery.target === target
      && lastOutcomeQuery.service === service;
    if (sameQuery) return;
    lastOutcomeQuery = {
      recordHash: room.room.recordHash,
      versionsLength: room.versions.length,
      target,
      service,
    };

    const token = outcomesGuard.next();
    const querySessionKey = currentSessionKey;
    if (!target) {
      outcomes = [];
      error = '';
      syncControls();
      return;
    }

    const loader = currentProps.loadOutcomes ?? defaultLoadOutcomes;
    void loader(room, service, target).then(
      rows => {
        if (!mounted || !outcomesGuard.isCurrent(token) || currentSessionKey !== querySessionKey) return;
        outcomes = rows;
        error = '';
        syncControls();
      },
      err => {
        if (!mounted || !outcomesGuard.isCurrent(token) || currentSessionKey !== querySessionKey) return;
        error = errorText(err);
        syncControls();
      },
    );
  }

  const mountHandle = mount(container, scope => {
    scope.onCleanup(() => {
      mounted = false;
      outcomesGuard.invalidate();
      forecastList.dispose();
      outcomeList.dispose();
      reviewList.dispose();
    });

    scope.listen(forecastSelect, 'change', () => {
      resultHash = forecastSelect.value;
      outcomeId = '';
      refreshOutcomesIfNeeded();
      syncControls();
    });

    scope.listen(outcomeSelect, 'change', () => {
      outcomeId = outcomeSelect.value;
      syncControls();
    });

    scope.listen(decisionSelect, 'change', () => {
      decision = decisionSelect.value as ForecastReview['decision'];
      syncControls();
    });

    scope.listen(evaluationSelect, 'change', () => {
      evaluation = evaluationSelect.value as ForecastReview['evaluation'];
      syncControls();
    });

    scope.listen(confirmedInput, 'change', () => {
      confirmed = confirmedInput.checked;
      syncControls();
    });

    scope.listen(reasonInput, 'input', () => {
      reason = reasonInput.value;
    });

    scope.listen(form, 'submit', event => {
      event.preventDefault();
      if (submitting || !canSaveReview({
        room: currentProps.room,
        accountKeyId: currentProps.service.identity.keyId,
        busy: currentProps.busy,
        submitting,
        outcomeId,
        decision,
        confirmed,
      })) {
        return;
      }

      submitting = true;
      syncControls();

      const submitRoom = currentProps.room;
      const submitService = currentProps.service;
      const submitAction = currentProps.action;
      const submitFn = currentProps.submitReview ?? submitDefaultReview;
      const submitSessionKey = currentSessionKey;
      const capturedResultHash = resultHash;
      const capturedOutcomeId = outcomeId;
      const capturedDecision = decision;
      const capturedEvaluation = evaluation;
      const capturedReason = reason;
      const capturedConfirmed = confirmed;
      const result = submitRoom.results.find(item => item.recordHash === capturedResultHash);
      const matchingOutcomes = selectOutcomeOptions(submitRoom, capturedResultHash, outcomes);
      const outcome = matchingOutcomes.find(item => item.revision === capturedOutcomeId);

      void submitAction('Saving outcome review', async () => {
        if (!result || !outcome) throw new Error('Select a forecast and its exact outcome revision');
        const lead = result.payload.output.timestamps.indexOf(outcome.time) + 1;
        const supersedes = findSupersededReview(submitRoom, capturedResultHash, lead);
        await submitFn({
          service: submitService,
          roomId: submitRoom.room.payload.id,
          resultHash: capturedResultHash,
          outcomeVersion: outcome.version,
          outcomeRevision: outcome.revision,
          decision: capturedDecision,
          reason: capturedReason,
          outcomeRuleConfirmed: capturedConfirmed,
          evaluation: capturedEvaluation,
          supersedes,
        });
        if (!mounted || currentSessionKey !== submitSessionKey) return;
        reason = '';
        confirmed = false;
        confirmedInput.checked = false;
        setInputValue(reasonInput, '');
      }).finally(() => {
        submitting = false;
        if (mounted) syncControls();
      });
    });

    return detailsEl;
  });

  syncControls();
  refreshOutcomesIfNeeded();

  return {
    update(next: RoomReviewProps) {
      if (!mounted) return;
      currentProps = next;
      const nextSessionKey = reviewSessionKey(next.room.room.payload.id, next.service.identity.keyId);
      if (nextSessionKey !== currentSessionKey) {
        currentSessionKey = nextSessionKey;
        outcomesGuard.invalidate();
        lastOutcomeQuery = null;
        resultHash = '';
        outcomeId = '';
        decision = 'admitted';
        evaluation = 'retrospective';
        reason = '';
        confirmed = false;
        error = '';
        outcomes = [];
        setInputValue(reasonInput, '');
        confirmedInput.checked = false;
        forecastSelect.value = '';
        outcomeSelect.value = '';
        decisionSelect.value = 'admitted';
        evaluationSelect.value = 'retrospective';
      }
      refreshOutcomesIfNeeded();
      syncControls();
    },
    unmount() {
      mountHandle.unmount();
    },
  };
}
