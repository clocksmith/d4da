import { useEffect, useState } from 'preact/hooks';
import { utcNow, type RoomService } from '../../rooms/room';
import { firstRetainedOutcomes } from '../../rooms/outcomes';
import { reviewForecast, admittedReviews } from '../../rooms/review';
import { allowed } from '../../rooms/policy';
import type { ForecastReview, RoomState } from '../../rooms/types';

type Outcome = { version: string; revision: string; time: string; value: string; publishedAt: string };

export function RoomReview({ room, service, action, busy }: {
  room: RoomState; service: RoomService; busy: boolean;
  action: (label: string, work: (signal: AbortSignal) => Promise<void>) => Promise<void>;
}) {
  const [outcomes, setOutcomes] = useState<Outcome[]>([]);
  const [resultHash, setResultHash] = useState('');
  const [outcomeId, setOutcomeId] = useState('');
  const [decision, setDecision] = useState<ForecastReview['decision']>('admitted');
  const [evaluation, setEvaluation] = useState<ForecastReview['evaluation']>('retrospective');
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState('');
  const result = room.results.find(r => r.recordHash === resultHash);
  const target = room.runs.find(run => run.recordHash === result?.payload.runHash)?.payload.snapshot.streamId;

  useEffect(() => {
    let stopped = false;
    void (async () => {
      const rows: Outcome[] = [];
      if (target) for (const outcome of (await firstRetainedOutcomes(room, service.store, target, utcNow())).values()) {
        if (outcome.row.value !== null) rows.push({ version: outcome.versionHash, revision: outcome.row.id,
          time: outcome.row.eventTime, value: outcome.row.value, publishedAt: outcome.publishedAt });
      }
      if (!stopped) { setOutcomes(rows); setError(''); }
    })().catch(error => { if (!stopped) setError(String(error)); });
    return () => { stopped = true; };
  }, [room.room.recordHash, room.versions.length, target, service]);
  const options = result ? outcomes.filter(row => result.payload.output.timestamps.includes(row.time)) : [];
  const admitted = admittedReviews(room);

  return <details className="room-review"><summary>Review outcomes · {admitted.length} currently admitted</summary>
    <p>Receiving a forecast does not admit it as evidence. Select its exact observed outcome, state your edition check, and retain a review.</p>
    {error && <p role="alert">{error}</p>}
    <form onSubmit={event => {
      event.preventDefault();
      void action('Saving outcome review', async () => {
        const outcome = options.find(o => o.revision === outcomeId);
        if (!result || !outcome) throw new Error('Select a forecast and its exact outcome revision');
        const lead = result.payload.output.timestamps.indexOf(outcome.time) + 1;
        const previous = room.reviews.filter(r => r.payload.resultHash === resultHash && r.payload.scope.horizon === lead).at(-1);
        await reviewForecast(service, room.room.payload.id, resultHash, outcome.version, outcome.revision, {
          decision, reason, outcomeRuleConfirmed: confirmed, evaluation, supersedes: previous?.recordHash,
        });
        setReason(''); setConfirmed(false);
      });
    }}>
      <label>Forecast<select aria-label="Forecast" required value={resultHash} onChange={event => { setResultHash(event.currentTarget.value); setOutcomeId(''); }}>
        <option value="">Choose a retained forecast</option>
        {room.results.map(r => <option value={r.recordHash} key={r.recordHash}>{room.runs.find(run => run.recordHash === r.payload.runHash)?.payload.model}
          {' · ' + r.payload.output.timestamps[0].slice(0, 10) + ' · issued ' + r.payload.completedAt}</option>)}
      </select></label>
      <label>Observed outcome<select aria-label="Observed outcome" required value={outcomeId} onChange={event => setOutcomeId(event.currentTarget.value)}>
        <option value="">{options.length ? 'Choose the exact outcome edition' : 'No outcome observation for this forecast yet'}</option>
        {options.map(o => <option value={o.revision} key={o.revision}>{o.time.slice(0, 10)} · {o.value} · retained {o.publishedAt}</option>)}
      </select></label>
      <label>Decision<select aria-label="Decision" value={decision} onChange={event => setDecision(event.currentTarget.value as ForecastReview['decision'])}>
        <option value="admitted">Admit for this scope</option><option value="rejected">Reject</option>
        <option value="disputed">Dispute</option><option value="revoked">Revoke an earlier review</option>
      </select></label>
      <label>Evaluation<select aria-label="Evaluation" value={evaluation} onChange={event => setEvaluation(event.currentTarget.value as ForecastReview['evaluation'])}>
        <option value="retrospective">Retrospective</option><option value="prospective">Prospective: forecast preceded the outcome</option>
      </select></label>
      <label><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.currentTarget.checked)} />
        I checked that this outcome edition satisfies the room's first-published rule</label>
      <label>Reason and evidence reference<textarea required maxLength={4096} value={reason} rows={3} onInput={event => setReason(event.currentTarget.value)} /></label>
      <p className="room-muted">Reviews expire after 30 days. A later review of the same forecast period explicitly supersedes the earlier one. Every revision remains in the archive.</p>
      <button disabled={busy || !allowed(room, service.identity.keyId, 'review') || !outcomeId || (decision === 'admitted' && !confirmed)}>Save review</button>
    </form>
    {room.reviews.map(review => <p key={review.recordHash}><strong>{review.payload.decision}</strong> · {review.payload.evaluation} · absolute error {review.payload.mae.toFixed(3)} ·
      {' pinball ' + review.payload.pinball.toFixed(3)}<br />{review.payload.reason}<br /><code>{review.recordHash}</code></p>)}
  </details>;
}
