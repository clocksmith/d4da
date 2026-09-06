import { readVersionRows } from './room';
import type { RoomStore } from './store';
import type { ObservationRevision, RoomState } from './types';

export interface RetainedOutcome { row: ObservationRevision; versionHash: string; publishedAt: string }

/** First retained observations are reproducible. Original source-edition confirmation remains a reviewer claim. */
export async function firstRetainedOutcomes(state: RoomState, store: RoomStore, streamId: string,
  cutoff: string, available?: Set<string>): Promise<Map<string, RetainedOutcome>> {
  const outcomes = new Map<string, RetainedOutcome>();
  const firstNumeric = new Set<string>();
  let rowsRead = 0;
  for (const version of state.versions.filter(v => v.payload.descriptor.id === streamId && v.payload.descriptor.kind === 'observation')
    .sort((a, b) => a.payload.sequence - b.payload.sequence)) {
    if (version.payload.publishedAt > cutoff) continue;
    const rows = await readVersionRows(version, store);
    rowsRead += rows.length;
    if (rowsRead > 1000000) throw new Error('Outcome evaluation exceeds the one-million revision budget');
    for (const row of rows) {
      if (row.value === null || firstNumeric.has(row.eventTime)) continue;
      firstNumeric.add(row.eventTime);
      if (row.eventTime > cutoff || (row.sourceRelease !== null && row.sourceRelease > cutoff) ||
          (available && !available.has(version.recordHash))) continue;
      outcomes.set(row.eventTime, { row, versionHash: version.recordHash, publishedAt: version.payload.publishedAt });
    }
  }
  return outcomes;
}

export function prospectiveOutcome(outcome: RetainedOutcome, completedAt: string, inputCutoff: string): boolean {
  // A conservative end-of-day availability bound cannot establish that a result
  // preceded publication earlier that day. Unknown timing remains retrospective.
  if (outcome.row.sourceRelease === null || outcome.row.releasePrecision === 'unknown') return false;
  const lowerBound = outcome.row.releasePrecision === 'instant' && outcome.row.sourceRelease !== null
    ? outcome.row.sourceRelease : outcome.row.releasePrecision === 'day' && outcome.row.sourceRelease !== null
      ? outcome.row.sourceRelease.slice(0, 10) + 'T00:00:00.000Z' : outcome.row.sourceRelease;
  return completedAt < outcome.publishedAt && inputCutoff < outcome.row.eventTime &&
    completedAt < lowerBound;
}
