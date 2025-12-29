/**
 * Portable Truth Exporter
 *
 * Exports time-series visualizations with embedded cryptographic metadata.
 * Enables verification of chart authenticity and data provenance.
 */

import { h, Fragment, FunctionComponent } from 'preact';
import { useState, useCallback } from 'preact/hooks';
import type { FeedId, CID, Address, Hash } from '../catalog/types';
import {
  createPortableTruthMetadata,
  encodePortableTruthMetadata,
  type PortableTruthMetadata,
} from '../catalog/attestation';

// =============================================================================
// Types
// =============================================================================

export interface PortableTruthExporterProps {
  /** Reference to the canvas element to export. */
  canvasRef: HTMLCanvasElement | null;
  /** Feed ID of the displayed data. */
  feedId: FeedId;
  /** Content CID. */
  cid: CID;
  /** Raw data for hash computation. */
  data: ArrayBuffer | Uint8Array;
  /** Optional query string used to filter data. */
  query?: string;
  /** Exporter's wallet address (optional). */
  exporterAddress?: Address;
  /** Feed name for filename. */
  feedName?: string;
  /** Whether redistribution is allowed. */
  redistributionAllowed?: boolean;
  /** Callback when export completes. */
  onExport?: (metadata: PortableTruthMetadata) => void;
}

export interface ExportState {
  status: 'idle' | 'computing' | 'exporting' | 'done' | 'error';
  progress?: string;
  error?: string;
  metadata?: PortableTruthMetadata;
}

// =============================================================================
// Component
// =============================================================================

export const PortableTruthExporter: FunctionComponent<PortableTruthExporterProps> = ({
  canvasRef,
  feedId,
  cid,
  data,
  query,
  exporterAddress,
  feedName,
  redistributionAllowed = true,
  onExport,
}) => {
  const [state, setState] = useState<ExportState>({ status: 'idle' });
  const [showMetadata, setShowMetadata] = useState(false);

  const handleExport = useCallback(async () => {
    if (!canvasRef || !redistributionAllowed) return;

    try {
      setState({ status: 'computing', progress: 'Computing data hash...' });

      // Create Portable Truth metadata
      const metadata = await createPortableTruthMetadata({
        feedId,
        cid,
        data,
        query,
        exporter: exporterAddress,
      });

      setState({ status: 'exporting', progress: 'Generating image...', metadata });

      // Get canvas as blob
      const blob = await new Promise<Blob | null>((resolve) => {
        canvasRef.toBlob(resolve, 'image/png');
      });

      if (!blob) {
        throw new Error('Failed to create image blob');
      }

      // Read blob as array buffer
      const arrayBuffer = await blob.arrayBuffer();
      const uint8 = new Uint8Array(arrayBuffer);

      // Embed metadata as PNG tEXt chunk
      const embeddedPng = embedMetadataInPng(uint8, metadata);

      // Create download - use slice to get a proper ArrayBuffer
      const downloadBuffer = embeddedPng.buffer.slice(0) as ArrayBuffer;
      const downloadBlob = new Blob([downloadBuffer], { type: 'image/png' });
      const url = URL.createObjectURL(downloadBlob);
      const filename = `${feedName || feedId}-${Date.now()}.png`;

      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);

      setState({ status: 'done', metadata });
      onExport?.(metadata);
    } catch (error) {
      setState({
        status: 'error',
        error: error instanceof Error ? error.message : 'Export failed',
      });
    }
  }, [canvasRef, feedId, cid, data, query, exporterAddress, feedName, redistributionAllowed, onExport]);

  const copyMetadata = useCallback(() => {
    if (state.metadata) {
      const encoded = encodePortableTruthMetadata(state.metadata);
      navigator.clipboard.writeText(encoded);
    }
  }, [state.metadata]);

  // Check if export is allowed
  if (!redistributionAllowed) {
    return (
      <div style={styles.container}>
        <div style={styles.warning}>
          <span style={styles.warningIcon}>[!]</span>
          <span>This feed cannot be redistributed. Export is disabled.</span>
        </div>
      </div>
    );
  }

  return (
    <div style={styles.container}>
      <div style={styles.header}>
        <span style={styles.title}>Portable Truth Export</span>
        <span style={styles.subtitle}>Embed verifiable data provenance</span>
      </div>

      <div style={styles.actions}>
        <button
          style={{
            ...styles.button,
            ...(state.status === 'computing' || state.status === 'exporting'
              ? styles.buttonDisabled
              : {}),
          }}
          onClick={handleExport}
          disabled={state.status === 'computing' || state.status === 'exporting' || !canvasRef}
        >
          {state.status === 'idle' && '[>] Export PNG'}
          {state.status === 'computing' && '[...] Computing...'}
          {state.status === 'exporting' && '[...] Exporting...'}
          {state.status === 'done' && '[+] Export Again'}
          {state.status === 'error' && '[!] Retry Export'}
        </button>
      </div>

      {state.progress && state.status !== 'done' && state.status !== 'error' && (
        <div style={styles.progress}>{state.progress}</div>
      )}

      {state.error && (
        <div style={styles.error}>{state.error}</div>
      )}

      {state.status === 'done' && state.metadata && (
        <div style={styles.success}>
          <div style={styles.successHeader}>
            <span style={styles.checkmark}>[+]</span>
            <span>Export complete with embedded verification data</span>
          </div>

          <button
            style={styles.linkButton}
            onClick={() => setShowMetadata(!showMetadata)}
          >
            {showMetadata ? '[-] Hide metadata' : '[+] Show metadata'}
          </button>

          {showMetadata && (
            <div style={styles.metadataBox}>
              <div style={styles.metadataRow}>
                <span style={styles.metadataLabel}>Feed:</span>
                <span style={styles.metadataValue}>{state.metadata.feedId}</span>
              </div>
              <div style={styles.metadataRow}>
                <span style={styles.metadataLabel}>CID:</span>
                <span style={styles.metadataValue}>{state.metadata.cid.slice(0, 16)}...</span>
              </div>
              <div style={styles.metadataRow}>
                <span style={styles.metadataLabel}>Hash:</span>
                <span style={styles.metadataValue}>{state.metadata.dataHash.slice(0, 16)}...</span>
              </div>
              <div style={styles.metadataRow}>
                <span style={styles.metadataLabel}>Exported:</span>
                <span style={styles.metadataValue}>
                  {new Date(state.metadata.exportedAt).toISOString()}
                </span>
              </div>
              {state.metadata.exporter && (
                <div style={styles.metadataRow}>
                  <span style={styles.metadataLabel}>Exporter:</span>
                  <span style={styles.metadataValue}>{state.metadata.exporter.slice(0, 10)}...</span>
                </div>
              )}
              <button style={styles.copyButton} onClick={copyMetadata}>
                [copy] Copy Metadata
              </button>
            </div>
          )}
        </div>
      )}

      <div style={styles.footer}>
        <span style={styles.footerText}>
          Embedded metadata enables anyone to verify this chart against the original data.
        </span>
      </div>
    </div>
  );
};

// =============================================================================
// PNG Metadata Embedding
// =============================================================================

/**
 * Embed Portable Truth metadata as a PNG tEXt chunk.
 * This is a simple implementation that adds metadata without a full PNG library.
 */
function embedMetadataInPng(
  pngData: Uint8Array,
  metadata: PortableTruthMetadata
): Uint8Array {
  const encoded = encodePortableTruthMetadata(metadata);
  const keyword = 'D4DA-PortableTruth';

  // Create tEXt chunk
  // Format: keyword (null-terminated) + text
  const keywordBytes = new TextEncoder().encode(keyword);
  const textBytes = new TextEncoder().encode(encoded);

  const chunkData = new Uint8Array(keywordBytes.length + 1 + textBytes.length);
  chunkData.set(keywordBytes, 0);
  chunkData[keywordBytes.length] = 0; // null terminator
  chunkData.set(textBytes, keywordBytes.length + 1);

  // Calculate CRC32
  const chunkType = new TextEncoder().encode('tEXt');
  const crcInput = new Uint8Array(chunkType.length + chunkData.length);
  crcInput.set(chunkType, 0);
  crcInput.set(chunkData, chunkType.length);
  const crc = crc32(crcInput);

  // Build chunk: length (4 bytes) + type (4 bytes) + data + CRC (4 bytes)
  const chunk = new Uint8Array(4 + 4 + chunkData.length + 4);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, chunkData.length, false); // big-endian length
  chunk.set(chunkType, 4);
  chunk.set(chunkData, 8);
  view.setUint32(8 + chunkData.length, crc, false); // big-endian CRC

  // Find IEND chunk and insert tEXt before it
  // PNG signature is 8 bytes, then chunks
  const iendPos = findIendPosition(pngData);

  // Create new PNG with embedded chunk
  const result = new Uint8Array(pngData.length + chunk.length);
  result.set(pngData.subarray(0, iendPos), 0);
  result.set(chunk, iendPos);
  result.set(pngData.subarray(iendPos), iendPos + chunk.length);

  return result;
}

/**
 * Find the position of the IEND chunk in a PNG.
 */
function findIendPosition(pngData: Uint8Array): number {
  // PNG signature is 8 bytes
  let pos = 8;

  while (pos < pngData.length) {
    const view = new DataView(pngData.buffer, pngData.byteOffset + pos, 8);
    const length = view.getUint32(0, false);
    const type = new TextDecoder().decode(pngData.subarray(pos + 4, pos + 8));

    if (type === 'IEND') {
      return pos;
    }

    // Move to next chunk: length (4) + type (4) + data (length) + CRC (4)
    pos += 4 + 4 + length + 4;
  }

  // Fallback: insert before last 12 bytes (IEND chunk is always 12 bytes)
  return pngData.length - 12;
}

/**
 * Calculate CRC32 for PNG chunk validation.
 */
function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  const table = getCrc32Table();

  for (let i = 0; i < data.length; i++) {
    crc = table[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }

  return (crc ^ 0xffffffff) >>> 0;
}

let crc32Table: Uint32Array | null = null;

function getCrc32Table(): Uint32Array {
  if (crc32Table) return crc32Table;

  crc32Table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    crc32Table[i] = c;
  }
  return crc32Table;
}

// =============================================================================
// Styles
// =============================================================================

const styles: Record<string, h.JSX.CSSProperties> = {
  container: {
    fontFamily: 'monospace',
    fontSize: '12px',
    padding: '12px',
    border: '1px solid #333',
    borderRadius: '4px',
    backgroundColor: '#1a1a1a',
    color: '#e0e0e0',
  },
  header: {
    marginBottom: '12px',
  },
  title: {
    display: 'block',
    fontWeight: 'bold',
    marginBottom: '4px',
  },
  subtitle: {
    display: 'block',
    color: '#888',
    fontSize: '11px',
  },
  actions: {
    marginBottom: '12px',
  },
  button: {
    fontFamily: 'monospace',
    fontSize: '12px',
    padding: '8px 16px',
    backgroundColor: '#2a2a2a',
    color: '#4fc3f7',
    border: '1px solid #4fc3f7',
    borderRadius: '2px',
    cursor: 'pointer',
  },
  buttonDisabled: {
    opacity: 0.5,
    cursor: 'not-allowed',
  },
  progress: {
    color: '#888',
    marginBottom: '8px',
  },
  error: {
    color: '#ff6b6b',
    marginBottom: '8px',
  },
  warning: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    color: '#ffa726',
    padding: '8px',
    backgroundColor: 'rgba(255, 167, 38, 0.1)',
    borderRadius: '2px',
  },
  warningIcon: {
    fontWeight: 'bold',
  },
  success: {
    backgroundColor: 'rgba(79, 195, 247, 0.1)',
    padding: '12px',
    borderRadius: '2px',
    marginBottom: '12px',
  },
  successHeader: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    color: '#4fc3f7',
    marginBottom: '8px',
  },
  checkmark: {
    fontWeight: 'bold',
  },
  linkButton: {
    fontFamily: 'monospace',
    fontSize: '11px',
    background: 'none',
    border: 'none',
    color: '#888',
    cursor: 'pointer',
    padding: 0,
    marginBottom: '8px',
  },
  metadataBox: {
    backgroundColor: '#2a2a2a',
    padding: '8px',
    borderRadius: '2px',
    marginTop: '8px',
  },
  metadataRow: {
    display: 'flex',
    marginBottom: '4px',
  },
  metadataLabel: {
    color: '#888',
    width: '80px',
  },
  metadataValue: {
    color: '#e0e0e0',
    fontFamily: 'monospace',
  },
  copyButton: {
    fontFamily: 'monospace',
    fontSize: '11px',
    padding: '4px 8px',
    backgroundColor: '#333',
    color: '#888',
    border: '1px solid #444',
    borderRadius: '2px',
    cursor: 'pointer',
    marginTop: '8px',
  },
  footer: {
    borderTop: '1px solid #333',
    paddingTop: '8px',
    marginTop: '12px',
  },
  footerText: {
    color: '#666',
    fontSize: '10px',
  },
};

export default PortableTruthExporter;
