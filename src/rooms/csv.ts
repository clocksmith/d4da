import type { ObservationRevision, StreamDescriptor } from './types';

import { parseCsvFields } from '../lib/csv.ts';
export { parseCsvFields } from '../lib/csv.ts';

export function parseSeriesCsv(text: string): Omit<ObservationRevision, 'id' | 'supersedes'>[] {
  const rows = parseCsvFields(text);
  const header = rows.shift()?.map(s => s.trim());
  if (!header || header[0] !== 'date' || header[1] !== 'value' || header.length > 3 ||
    (header.length === 3 && header[2] !== 'source_release') || !rows.length || rows.length > 100000) {
    throw new Error('CSV must contain date,value and optionally source_release');
  }
  return rows.map(fields => {
    if (fields.length !== header.length) throw new Error('CSV row width differs from header');
    const [date, value, release] = fields.map(s => s.trim());
    const sourceDay = release && /^\d{4}-\d\d-\d\d$/.test(release);
    return { eventTime: /^\d{4}-\d\d-\d\d$/.test(date) ? date + 'T00:00:00.000Z' : date,
      value: value || null, quality: value ? 'reported' : 'missing',
      sourceRelease: release ? sourceDay ? release + 'T23:59:59.999Z' : release : null,
      releasePrecision: release ? sourceDay ? 'day' : 'instant' : 'unknown' };
  });
}

export function csvDescriptor(name: string, unit: string, stepMs: number, share: boolean, license: string): StreamDescriptor {
  if (!license.trim()) throw new Error('Declare the permission or license for this data');
  return { id: 'file:' + crypto.randomUUID(), name, unit, kind: 'observation', calendar: 'Regular UTC calendar supplied by the importer',
    stepMs, dimensions: {}, rights: { sourceUrl: 'file:' + name, licenseUrl: license, attribution: 'Imported by the room contributor: ' + name,
      execute: true, share, derivatives: true, expiresAt: null } };
}
