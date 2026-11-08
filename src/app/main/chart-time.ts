/** One date domain for every line, including sparse and unequal-length series. */
export function chartTimeDomain(series: { timestamps: Float64Array }[]): [number, number] {
  const populated = series.filter(s => s.timestamps.length);
  if (!populated.length) return [0, 1];
  return [Math.min(...populated.map(s => s.timestamps[0]!)),
    Math.max(...populated.map(s => s.timestamps[s.timestamps.length - 1]!))];
}

export function timeFraction(time: number, [start, end]: [number, number]): number {
  return end === start ? 0.5 : (time - start) / (end - start);
}

/** Hover never invents a value outside a series' coverage or substitutes its index. */
export function nearestObservation(timestamps: Float64Array, time: number): number | null {
  if (!timestamps.length || time < timestamps[0]! || time > timestamps[timestamps.length - 1]!) return null;
  let lo = 0, hi = timestamps.length - 1;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (timestamps[mid]! < time) lo = mid + 1;
    else hi = mid;
  }
  return lo > 0 && time - timestamps[lo - 1]! < timestamps[lo]! - time ? lo - 1 : lo;
}
