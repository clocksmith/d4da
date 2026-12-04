/**
 * Persistent URL state synchronization for the D4DA Release Workbench.
 */

import type { RangeWindow, ReleaseUrlState } from './types';

const VALID_RANGES = new Set<RangeWindow>(['12w', '26w', '1y', 'all']);

export function readReleaseUrlState(search = window.location.search): ReleaseUrlState {
  const params = new URLSearchParams(search);
  const series = params.get('series')?.trim() || 'eia-natgas';
  const releaseId = params.get('release')?.trim() || null;
  const compareId = params.get('compare')?.trim() || null;
  const callId = params.get('call')?.trim() || null;
  const rawRange = params.get('range')?.trim() as RangeWindow | undefined;
  const range: RangeWindow = rawRange && VALID_RANGES.has(rawRange) ? rawRange : '12w';

  return {
    series,
    releaseId,
    compareId,
    callId,
    range,
  };
}

export function writeReleaseUrlState(state: ReleaseUrlState): void {
  const url = new URL(window.location.href);
  url.searchParams.set('series', state.series);
  if (state.releaseId) url.searchParams.set('release', state.releaseId);
  else url.searchParams.delete('release');
  if (state.compareId) url.searchParams.set('compare', state.compareId);
  else url.searchParams.delete('compare');
  if (state.callId) url.searchParams.set('call', state.callId);
  else url.searchParams.delete('call');
  url.searchParams.set('range', state.range);
  window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
}
