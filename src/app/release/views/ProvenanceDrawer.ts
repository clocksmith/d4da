/**
 * Collapsible provenance & vintage integrity drawer view module.
 * Surfaces active vintage hashes, server persistence backend, context-spine separation,
 * and local archive JSON import.
 */

import { formatFailure } from '../../../vanilla/core/failure';
import { el, setChildren } from '../../../vanilla/dom/dom';
import { createActionButton } from '../../../vanilla/ui/controls';
import type { VintageSnapshot } from '../types';
import { parseImportedArchiveJson } from '../vintage';

export function createProvenanceDrawer(options: {
  onImportVintage: (vintage: VintageSnapshot) => void;
  onError: (message: string) => void;
}) {
  const provenanceGridEl = el('div', { className: 'd4-release-provenance-grid' });
  const archiveFileInput = el('input', {
    className: 'd4-visually-hidden',
    attrs: { id: 'd4-archive-import', type: 'file', accept: '.json' },
    on: {
      change: () => {
        const file = archiveFileInput.files?.[0];
        if (!file) return;
        void file
          .text()
          .then((text) => parseImportedArchiveJson(text))
          .then((imported) => options.onImportVintage(imported))
          .catch((err) => options.onError(formatFailure(err)))
          .finally(() => {
            archiveFileInput.value = '';
          });
      },
    },
  });

  const importBtn = createActionButton({
    label: 'Import archive JSON',
    variant: 'ghost',
    size: 'sm',
    onClick: () => archiveFileInput.click(),
  });

  const element = el(
    'details',
    { className: 'd4-card d4-release-provenance' },
    el('summary', {
      className: 'd4-release-provenance__summary',
      text: 'Vintage integrity, source receipts & archive import',
    }),
    provenanceGridEl,
    el('div', { className: 'd4-release-provenance__actions' }, importBtn, archiveFileInput),
  );

  function update(input: {
    nowVintage: VintageSnapshot;
    thenVintage: VintageSnapshot;
    contextSpine: VintageSnapshot | null;
    serverArchiveBackend: string;
    serverArchiveCount: number;
  }): void {
    const { nowVintage, thenVintage, contextSpine, serverArchiveBackend, serverArchiveCount } =
      input;
    setChildren(provenanceGridEl, [
      el(
        'div',
        { className: 'd4-release-prov-card' },
        el('strong', { text: `Now: ${nowVintage.label}` }),
        el('div', {
          className: 'd4-mono d4-text-muted',
          text: `kind=${nowVintage.kind} · origin=${nowVintage.origin} · pointInTime=${String(nowVintage.isPointInTime)}`,
        }),
        el('div', { className: 'd4-text-secondary', text: nowVintage.provenanceNote }),
        nowVintage.sourceArtifactHash
          ? el('div', {
              className: 'd4-mono d4-text-dim',
              text: `hash=${nowVintage.sourceArtifactHash}`,
            })
          : null,
      ),
      el(
        'div',
        { className: 'd4-release-prov-card' },
        el('strong', { text: `As known then: ${thenVintage.label}` }),
        el('div', {
          className: 'd4-mono d4-text-muted',
          text: `kind=${thenVintage.kind} · origin=${thenVintage.origin} · pointInTime=${String(thenVintage.isPointInTime)}`,
        }),
        el('div', { className: 'd4-text-secondary', text: thenVintage.provenanceNote }),
        el('div', {
          className: 'd4-mono d4-text-dim',
          text: `serverArchive=${serverArchiveCount} snapshots (${serverArchiveBackend})`,
        }),
      ),
      el(
        'div',
        { className: 'd4-release-prov-card' },
        el('strong', {
          text: contextSpine
            ? `Context spine: ${contextSpine.observations.length} weeks`
            : 'Context spine: loading...',
        }),
        el('div', {
          className: 'd4-mono d4-text-muted',
          text: 'kind=latest-revised-baseline · isPointInTime=false',
        }),
        el('div', {
          className: 'd4-text-secondary',
          text:
            contextSpine?.provenanceNote ??
            '585-week latest revised history is kept strictly for seasonal context and never used as "as known then".',
        }),
      ),
    ]);
  }

  return { element, update };
}
