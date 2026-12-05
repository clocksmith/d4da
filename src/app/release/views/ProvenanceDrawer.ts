/**
 * Provenance & audit section inside the inspect drawer.
 * Displays active receipt signature details, vintage hashes, context-spine separation,
 * receipt download, and local archive JSON import.
 */

import { formatFailure } from '../../../vanilla/core/failure';
import { el, setChildren } from '../../../vanilla/dom/dom';
import { createActionButton } from '../../../vanilla/ui/controls';
import type { StoredCallRecord, VintageSnapshot } from '../types';
import { parseImportedArchiveJson } from '../vintage';

export function createProvenanceDrawer(options: {
  onImportVintage: (vintage: VintageSnapshot) => void;
  onError: (message: string) => void;
}) {
  const provenanceGridEl = el('div', { className: 'd4-release-provenance-grid' });
  let currentCall: StoredCallRecord | null = null;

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

  const downloadReceiptBtn = createActionButton({
    label: 'Download receipt JSON',
    variant: 'ghost',
    size: 'sm',
    onClick: () => {
      if (!currentCall) return;
      const blob = new Blob([JSON.stringify(currentCall, null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `d4da-call-${currentCall.id}.json`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
  });
  downloadReceiptBtn.hidden = true;

  const importBtn = createActionButton({
    label: 'Import archive JSON',
    variant: 'ghost',
    size: 'sm',
    onClick: () => archiveFileInput.click(),
  });

  const element = el(
    'section',
    { className: 'd4-card d4-release-panel' },
    el(
      'div',
      { className: 'd4-release-panel__head' },
      el('h2', { className: 'd4-section-title', text: 'Cryptographic provenance' }),
      el('span', { className: 'd4-text-dim d4-mono', text: 'SHA-256 · ECDSA P-256' }),
    ),
    provenanceGridEl,
    el(
      'div',
      { className: 'd4-release-provenance__actions' },
      downloadReceiptBtn,
      importBtn,
      archiveFileInput,
    ),
  );

  function update(input: {
    nowVintage: VintageSnapshot;
    thenVintage: VintageSnapshot;
    contextSpine: VintageSnapshot | null;
    serverArchiveBackend: string;
    serverArchiveCount: number;
    call: StoredCallRecord | null;
  }): void {
    const { nowVintage, thenVintage, contextSpine, serverArchiveBackend, serverArchiveCount, call } =
      input;
    currentCall = call;
    downloadReceiptBtn.hidden = !call;

    const cards: HTMLElement[] = [];
    if (call) {
      cards.push(
        el(
          'div',
          { className: 'd4-release-prov-card' },
          el('strong', { text: `Receipt: ${call.id}` }),
          el('div', {
            className: 'd4-mono d4-text-muted',
            text: call.receipt
              ? `arrived=${call.receipt.payload.receivedAt} · cutoff=${call.receipt.payload.releaseCutoffAt}`
              : call.proofSummary,
          }),
          call.payload.noteCommitment
            ? el('div', {
                className: 'd4-mono d4-text-dim',
                text: `noteCommitment=${call.payload.noteCommitment}`,
              })
            : null,
        ),
      );
    }

    cards.push(
      el(
        'div',
        { className: 'd4-release-prov-card' },
        el('strong', { text: `Now edition: ${nowVintage.label}` }),
        el('div', {
          className: 'd4-mono d4-text-muted',
          text: `kind=${nowVintage.kind} · origin=${nowVintage.origin} · serverArchive=${serverArchiveCount} (${serverArchiveBackend})`,
        }),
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
        el('strong', {
          text: contextSpine
            ? `Then: ${thenVintage.label} · Context: ${contextSpine.observations.length}w`
            : `Then: ${thenVintage.label}`,
        }),
        el('div', {
          className: 'd4-mono d4-text-muted',
          text: `thenKind=${thenVintage.kind} · contextSpine=${contextSpine ? 'latest-revised-baseline' : 'loading'}`,
        }),
        el('div', {
          className: 'd4-text-secondary',
          text:
            contextSpine?.provenanceNote ??
            'Revised history spine is kept strictly for context and never used as "as known then".',
        }),
      ),
    );

    setChildren(provenanceGridEl, cards);
  }

  return { element, update };
}
