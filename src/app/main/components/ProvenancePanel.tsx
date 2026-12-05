import type { FunctionComponent } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { computeSeriesHash } from '../../../network/verified-data';
import { trackProductEvent } from '../../../lib/product-analytics';
import type { SeriesData, SourceMetadata } from '../controller';
import { formatDate } from '../format';

export interface ProvenancePanelProps {
  series: SeriesData;
  metadata?: SourceMetadata;
}

function safeFileName(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

export const ProvenancePanel: FunctionComponent<ProvenancePanelProps> = ({
  series,
  metadata,
}) => {
  const [open, setOpen] = useState(false);
  const [contentHash, setContentHash] = useState<string | null>(null);
  const [hashError, setHashError] = useState(false);

  useEffect(() => {
    if (!open || contentHash || hashError) return;
    let cancelled = false;
    computeSeriesHash(
      series.id,
      Array.from(series.timestamps),
      Array.from(series.values),
    ).then((value) => {
      if (!cancelled) setContentHash(value);
    }).catch(() => {
      if (!cancelled) setHashError(true);
    });
    return () => {
      cancelled = true;
    };
  }, [contentHash, hashError, open, series]);

  const receipt = useMemo(() => ({
    schema: 'd4da.series-receipt.v1',
    seriesId: series.id,
    label: series.label,
    provider: series.provider,
    sourceUrl: series.capturedSource?.url ?? metadata?.sourceUrl ?? null,
    capturedSource: series.capturedSource ?? null,
    route: series.source,
    peerId: series.peerId ?? null,
    contentHash,
    digestMethod: 'SHA-256 over canonical series ID, timestamps, and values',
    observationCount: series.pointCount,
    eventTime: {
      start: series.timestamps.length > 0 ? series.timestamps[0] : null,
      end: series.timestamps.length > 0 ? series.timestamps[series.timestamps.length - 1] : null,
      frequency: metadata?.frequency ?? 'unknown',
    },
    loadedAt: series.loadedAt ?? null,
    license: series.license,
    transformations: ['source values preserved', 'visual normalization only'],
    exampleSnapshot: series.source === 'demo',
  }), [contentHash, metadata, series]);

  const downloadReceipt = () => {
    if (!contentHash) return;
    const blob = new Blob([JSON.stringify(receipt, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${safeFileName(series.id) || 'series'}-receipt.json`;
    anchor.click();
    URL.revokeObjectURL(url);
    if (series.source !== 'file') trackProductEvent('receipt_downloaded', {
      series_id: series.id,
      route: series.source,
    });
  };

  const start = series.timestamps[0];
  const end = series.timestamps[series.timestamps.length - 1];

  return (
    <details
      className="d4-provenance"
      onToggle={(event) => {
        const nextOpen = (event.currentTarget as HTMLDetailsElement).open;
        setOpen(nextOpen);
        if (nextOpen && series.source !== 'file') {
          trackProductEvent('provenance_opened', {
            series_id: series.id,
            route: series.source,
          });
        }
      }}
    >
      <summary>Provenance and receipt</summary>
      <dl className="d4-provenance__grid">
        <dt>Route</dt>
        <dd>{series.source === 'demo' ? 'Captured snapshot' : series.source === 'file' ? 'Local file' : series.source.toUpperCase()}{series.peerId ? ` via peer ${series.peerId.slice(0, 12)}` : ''}</dd>
        <dt>Provider</dt>
        <dd>{metadata?.provider ?? series.provider}</dd>
        <dt>Coverage</dt>
        <dd>{start !== undefined && end !== undefined ? `${formatDate(start)} to ${formatDate(end)}` : 'No observations'}</dd>
        <dt>Cadence</dt>
        <dd>{metadata?.frequency ?? 'unknown'}</dd>
        <dt>Observations</dt>
        <dd>{series.pointCount.toLocaleString()}</dd>
        <dt>Loaded</dt>
        <dd>{series.loadedAt ? new Date(series.loadedAt).toISOString() : 'not recorded'}</dd>
        <dt>Digest</dt>
        <dd className="d4-provenance__hash">
          {contentHash ?? (hashError ? 'digest unavailable' : 'computing SHA-256…')}
        </dd>
        {series.capturedSource && <><dt>Retained source digest</dt><dd className="d4-provenance__hash">{series.capturedSource.hash}</dd>
          {series.capturedSource.capturedAt && <><dt>Source captured</dt><dd>{series.capturedSource.capturedAt}</dd></>}
        </>}
      </dl>
      <div className="d4-provenance__actions">
        {(series.capturedSource?.url ?? metadata?.sourceUrl) && (
          <a href={series.capturedSource?.url ?? metadata?.sourceUrl} target="_blank" rel="noopener noreferrer">
            Open original source
          </a>
        )}
        {series.license.url && (
          <a href={series.license.url} target="_blank" rel="noopener noreferrer">
            License ({series.license.type})
          </a>
        )}
        {contentHash ? (
          <button
            type="button"
            className="d4-btn d4-btn--sm"
            onClick={downloadReceipt}
          >
            Download receipt
          </button>
        ) : !hashError ? (
          <span className="d4-text-muted">Preparing receipt…</span>
        ) : null}
      </div>
    </details>
  );
};
