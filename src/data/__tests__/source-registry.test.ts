import { describe, expect, it } from 'vitest';
import { getBootstrapFeeds } from '../bootstrap';
import { buildDataSources, identifyProvider, PROVIDER_LICENSES, selectSource, sourceLicense } from '../source-registry';

describe('one source identity across explorer and catalog', () => {
  it.each(Object.keys(PROVIDER_LICENSES))('preserves canonical provider %s', provider => {
    expect(identifyProvider({ provider })).toBe(provider);
  });
  it('retains each named asset, station, article and model-independent data source', () => {
    for (const feed of getBootstrapFeeds()) {
      const display = buildDataSources([feed])[0];
      const api = selectSource(feed);
      expect(api.fetcher).toBe(display.supported ? display.provider : 'unknown');
      for (const field of ['seriesId', 'symbol', 'productId', 'coinId', 'stationId', 'repoPath', 'article', 'location']) {
        if (display.params[field] !== undefined) expect(api.params[field]).toEqual(display.params[field]);
      }
    }
    const cpi = getBootstrapFeeds().find(feed => feed.name === 'Consumer Price Index (FRED)')!;
    expect(selectSource(cpi).params.seriesId).toBe('CPIAUCSL');
    expect(selectSource({ source: { provider: 'NY Fed' }, category: 'macro' }).fetcher).toBe('unknown');
  });
  it.each(['constructor', 'toString', '__proto__'])('rejects prototype names %s', name => {
    expect(selectSource({ source: { provider: name }, category: name })).toEqual({ fetcher: 'unknown', params: {} });
  });
  it('blocks conflicting rights and preserves source URL separately from license URL', () => {
    const feeds = getBootstrapFeeds();
    const source = buildDataSources(feeds).find(source => source.provider === 'fred')!;
    expect(sourceLicense(source).shareable).toBe(false);
    expect(source.sourceUrl).toContain('fred.stlouisfed.org');
    expect(sourceLicense({})).toEqual({ type: 'unknown', shareable: false });
  });
});
