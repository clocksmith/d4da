/** Deterministic reductions of retained source responses, never synthetic data. */
export function deriveCapturedSeries(parser: string, raw: unknown, start: string, end: string): { t: number[]; v: number[] } {
  const first = Date.parse(start), until = Date.parse(end), day = 86_400_000;
  if (!Number.isFinite(first) || !Number.isFinite(until) || first >= until) throw new Error('Invalid capture interval');
  const rows = new Map<number, number>();
  const require = (condition: unknown, message: string) => { if (!condition) throw new Error(message); };
  if (parser === 'kp-daily-max') {
    const data = raw as { Kp: number[]; datetime: string[] };
    require(Array.isArray(data.Kp) && Array.isArray(data.datetime) && data.Kp.length === data.datetime.length, 'Invalid Kp arrays');
    const slots = new Map<number, Set<number>>();
    data.datetime.forEach((date, i) => {
      const time = Date.parse(date), value = data.Kp[i]!;
      require(Number.isFinite(time) && Number.isFinite(value) && value >= 0 && value <= 9, 'Invalid Kp observation');
      if (time < first || time >= until) return;
      const bucket = Math.floor(time / day) * day;
      const seen = slots.get(bucket) ?? new Set<number>();
      require(!seen.has(time), 'Duplicate Kp observation');
      seen.add(time); slots.set(bucket, seen);
      rows.set(bucket, Math.max(rows.get(bucket) ?? 0, value));
    });
    for (const seen of slots.values()) require(seen.size === 8, 'Incomplete three-hour Kp day');
  } else if (parser === 'usgs-daily-count') {
    const data = raw as { metadata: { count?: number; limit: number; offset: number; status: number }; features: { id: string; properties: { time: number; mag: number; type: string } }[] };
    require(Array.isArray(data.features) && data.metadata?.status === 200 && data.metadata.limit === 20000
      && data.metadata.offset === 1 && data.features.length < data.metadata.limit
      && (data.metadata.count === undefined || data.metadata.count === data.features.length), 'Truncated earthquake response');
    for (let time = first; time < until; time += day) rows.set(time, 0);
    const seen = new Set<string>();
    for (const event of data.features) {
      const p = event.properties;
      require(event.id && !seen.has(event.id) && Number.isFinite(p.time) && Number.isFinite(p.mag) && p.mag >= 4.5 && p.type === 'earthquake', 'Invalid earthquake event');
      seen.add(event.id);
      if (p.time < first || p.time >= until) continue;
      const bucket = Math.floor(p.time / day) * day;
      rows.set(bucket, rows.get(bucket)! + 1);
    }
  } else if (parser === 'wikimedia-user') {
    const data = raw as { items: { timestamp: string; views: number; agent: string }[] };
    require(Array.isArray(data.items), 'Invalid pageview response');
    for (const item of data.items) {
      require(/^\d{10}$/.test(item.timestamp) && item.agent === 'user' && Number.isInteger(item.views) && item.views >= 0, 'Invalid user pageviews');
      const date = item.timestamp;
      const time = Date.parse(`${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}T00:00:00Z`);
      require(Number.isFinite(time) && !rows.has(time), 'Invalid or duplicate pageview date');
      if (time >= first && time < until) rows.set(time, item.views);
    }
  } else throw new Error('Unsupported capture parser: ' + parser);
  for (let time = first; time < until; time += day) require(rows.has(time), 'Missing captured day: ' + new Date(time).toISOString());
  const t = [...rows.keys()].sort((a, b) => a - b);
  return { t, v: t.map(time => rows.get(time)!) };
}
