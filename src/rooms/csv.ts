import type { ObservationRevision, StreamDescriptor } from './types';

/** Bounded RFC 4180 fields; source values remain exact decimal strings. */
export function parseCsvFields(text: string): string[][] {
  if (new TextEncoder().encode(text).length > 16 * 1024 * 1024) throw new Error('CSV exceeds 16 MiB');
  const rows: string[][] = [];
  let row: string[] = [], field = '', quoted = false, endedQuote = false;
  for (let i = 0; i <= text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === undefined) throw new Error('Unclosed CSV quote');
      if (char === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else { quoted = false; endedQuote = true; }
      } else field += char;
    } else if (char === ',' || char === '\n' || char === '\r' || char === undefined) {
      row.push(field); field = ''; endedQuote = false;
      if (char !== ',') {
        if (row.some(value => value.length)) rows.push(row);
        row = [];
        if (char === '\r' && text[i + 1] === '\n') i++;
      }
    } else if (char === '"' && !field.length && !endedQuote) quoted = true;
    else {
      if (endedQuote || char === '"') throw new Error('Invalid CSV field quoting');
      field += char;
    }
  }
  return rows;
}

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
