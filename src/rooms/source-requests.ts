import catalog from './starter-catalog.json' with { type: 'json' };

export const EIA_SOURCE_PATH = '/api/room-sources/eia-storage';
export const EIA_CURRENT_URL = 'https://ir.eia.gov/ngs/wngsr.json';
export const SOURCE_LIMIT = 2_000_000;
export const SOURCE_POLL_MS = 300_000;

/** Only compiled source identities may request origins. Imported URLs are never executed. */
export function sourceRequest(id: string, now = Date.now()) {
  if (id === 'eia') return { id, path: EIA_SOURCE_PATH, url: EIA_CURRENT_URL, maxBytes: 100_000, through: null };
  const entry = catalog.find(entry => entry.id === id);
  if (!entry) throw new Error('Unknown starter source');
  const url = new URL(entry.descriptor.rights.sourceUrl);
  // Daily observations must be complete. Reanalysis has an additional publication lag.
  const through = new Date(now - (entry.parser === 'openmeteo' ? 5 : 1) * 86400000).toISOString().slice(0, 10);
  if (entry.parser === 'fred-csv') url.searchParams.set('coed', through);
  else if (entry.parser === 'ecb-csv') url.searchParams.set('endPeriod', through);
  else if (entry.parser === 'openmeteo') url.searchParams.set('end_date', through);
  else if (entry.parser === 'wikimedia') url.pathname = url.pathname.replace(/\/\d{10}$/, '/' + through.replaceAll('-', '') + '00');
  else throw new Error('Unsupported starter source');
  return { id, path: '/api/room-sources/' + id, url: url.href, maxBytes: SOURCE_LIMIT, through };
}

export const SOURCE_IDS = ['eia', ...catalog.map(entry => entry.id)];
