/**
 * Portable Truth Verifier
 *
 * Verifies exported images with embedded Portable Truth metadata.
 * Extracts metadata from PNG files and validates against current data.
 */

import { h, Fragment, FunctionComponent } from 'preact';
import { useState, useCallback, useRef } from 'preact/hooks';
import type { FeedId, CID, Hash } from '../catalog/types';
import {
  decodePortableTruthMetadata,
  verifyPortableTruth,
  type PortableTruthMetadata,
} from '../catalog/attestation';
import type { DataCatalog } from '../catalog';

// =============================================================================
// Types
// =============================================================================

export interface PortableTruthVerifierProps {
  /** Catalog for fetching current data. */
  catalog?: DataCatalog;
  /** Optional callback to fetch data for a feed. */
  fetchData?: (feedId: FeedId, cid: CID) => Promise<ArrayBuffer | Uint8Array | null>;
  /** Callback when verification completes. */
  onVerify?: (result: VerificationResult) => void;
}

export interface VerificationResult {
  valid: boolean;
  metadata: PortableTruthMetadata | null;
  dataMatches: boolean;
  error?: string;
  currentDataAvailable: boolean;
}

export interface VerifierState {
  status: 'idle' | 'reading' | 'extracting' | 'fetching' | 'verifying' | 'done' | 'error';
  progress?: string;
  result?: VerificationResult;
  error?: string;
  imagePreview?: string;
}

// =============================================================================
// Component
// =============================================================================

export const PortableTruthVerifier: FunctionComponent<PortableTruthVerifierProps> = ({
  catalog,
  fetchData,
  onVerify,
}) => {
  const [state, setState] = useState<VerifierState>({ status: 'idle' });
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileSelect = useCallback(async (event: Event) => {
    const target = event.target as HTMLInputElement;
    const file = target.files?.[0];
    if (!file) return;

    try {
      setState({ status: 'reading', progress: 'Reading image file...' });

      // Read file as array buffer
      const arrayBuffer = await file.arrayBuffer();
      const uint8 = new Uint8Array(arrayBuffer);

      // Create preview
      const imagePreview = URL.createObjectURL(file);

      setState({
        status: 'extracting',
        progress: 'Extracting Portable Truth metadata...',
        imagePreview,
      });

      // Extract metadata from PNG
      const encoded = extractMetadataFromPng(uint8);

      if (!encoded) {
        setState({
          status: 'error',
          error: 'No Portable Truth metadata found in image',
          imagePreview,
          result: {
            valid: false,
            metadata: null,
            dataMatches: false,
            error: 'No metadata found',
            currentDataAvailable: false,
          },
        });
        return;
      }

      // Decode metadata
      const metadata = decodePortableTruthMetadata(encoded);

      if (!metadata) {
        setState({
          status: 'error',
          error: 'Failed to decode Portable Truth metadata',
          imagePreview,
          result: {
            valid: false,
            metadata: null,
            dataMatches: false,
            error: 'Invalid metadata format',
            currentDataAvailable: false,
          },
        });
        return;
      }

      // Try to fetch current data for verification
      let currentData: ArrayBuffer | Uint8Array | null = null;
      let currentDataAvailable = false;

      if (fetchData) {
        setState({
          status: 'fetching',
          progress: 'Fetching current data for comparison...',
          imagePreview,
        });

        try {
          currentData = await fetchData(metadata.feedId, metadata.cid);
          currentDataAvailable = currentData !== null;
        } catch {
          // Data fetch failed, continue without verification
        }
      }

      // Verify if we have current data
      let verificationResult: VerificationResult;

      if (currentData) {
        setState({
          status: 'verifying',
          progress: 'Verifying data integrity...',
          imagePreview,
        });

        const verification = await verifyPortableTruth(metadata, currentData);
        verificationResult = {
          valid: verification.valid,
          metadata,
          dataMatches: verification.dataMatches,
          error: verification.error,
          currentDataAvailable: true,
        };
      } else {
        // Can't verify without current data
        verificationResult = {
          valid: false,
          metadata,
          dataMatches: false,
          error: 'Cannot verify: current data not available',
          currentDataAvailable: false,
        };
      }

      setState({
        status: 'done',
        result: verificationResult,
        imagePreview,
      });

      onVerify?.(verificationResult);
    } catch (error) {
      setState({
        status: 'error',
        error: error instanceof Error ? error.message : 'Verification failed',
      });
    }
  }, [catalog, fetchData, onVerify]);

  const handleDropZoneClick = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleDrop = useCallback(
    (event: DragEvent) => {
      event.preventDefault();
      const file = event.dataTransfer?.files?.[0];
      if (file && fileInputRef.current) {
        const dataTransfer = new DataTransfer();
        dataTransfer.items.add(file);
        fileInputRef.current.files = dataTransfer.files;
        handleFileSelect({ target: fileInputRef.current } as unknown as Event);
      }
    },
    [handleFileSelect]
  );

  const handleDragOver = useCallback((event: DragEvent) => {
    event.preventDefault();
  }, []);

  const reset = useCallback(() => {
    setState({ status: 'idle' });
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
    if (state.imagePreview) {
      URL.revokeObjectURL(state.imagePreview);
    }
  }, [state.imagePreview]);

  return (
    <div style={styles.container}>
      <div style={styles.header}>
        <span style={styles.title}>Portable Truth Verifier</span>
        <span style={styles.subtitle}>Verify exported chart authenticity</span>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/png"
        style={{ display: 'none' }}
        onChange={handleFileSelect}
      />

      {state.status === 'idle' && (
        <div
          style={styles.dropZone}
          onClick={handleDropZoneClick}
          onDrop={handleDrop}
          onDragOver={handleDragOver}
        >
          <div style={styles.dropZoneIcon}>[?]</div>
          <div style={styles.dropZoneText}>
            Drop a PNG image here or click to select
          </div>
          <div style={styles.dropZoneHint}>
            Images exported from D4DA contain embedded verification data
          </div>
        </div>
      )}

      {(state.status === 'reading' ||
        state.status === 'extracting' ||
        state.status === 'fetching' ||
        state.status === 'verifying') && (
        <div style={styles.processing}>
          <div style={styles.spinner}>[...]</div>
          <div style={styles.progress}>{state.progress}</div>
        </div>
      )}

      {state.status === 'error' && (
        <div style={styles.resultContainer}>
          {state.imagePreview && (
            <img src={state.imagePreview} alt="Uploaded" style={styles.preview} />
          )}
          <div style={styles.errorResult}>
            <div style={styles.resultIcon}>[X]</div>
            <div style={styles.resultText}>{state.error}</div>
          </div>
          <button style={styles.resetButton} onClick={reset}>
            {'[<-]'} Try Another Image
          </button>
        </div>
      )}

      {state.status === 'done' && state.result && (
        <div style={styles.resultContainer}>
          {state.imagePreview && (
            <img src={state.imagePreview} alt="Verified" style={styles.preview} />
          )}

          {state.result.currentDataAvailable ? (
            state.result.valid ? (
              <div style={styles.successResult}>
                <div style={styles.resultIcon}>[+]</div>
                <div style={styles.resultText}>Verification Passed</div>
                <div style={styles.resultSubtext}>
                  Data hash matches - this chart is authentic
                </div>
              </div>
            ) : (
              <div style={styles.failedResult}>
                <div style={styles.resultIcon}>[!]</div>
                <div style={styles.resultText}>Verification Failed</div>
                <div style={styles.resultSubtext}>
                  {state.result.error || 'Data has changed since export'}
                </div>
              </div>
            )
          ) : (
            <div style={styles.pendingResult}>
              <div style={styles.resultIcon}>[?]</div>
              <div style={styles.resultText}>Metadata Extracted</div>
              <div style={styles.resultSubtext}>
                Cannot verify: current data not available for comparison
              </div>
            </div>
          )}

          {state.result.metadata && (
            <div style={styles.metadataSection}>
              <div style={styles.metadataTitle}>Embedded Metadata</div>
              <div style={styles.metadataGrid}>
                <div style={styles.metadataRow}>
                  <span style={styles.metadataLabel}>Feed ID:</span>
                  <span style={styles.metadataValue}>{state.result.metadata.feedId}</span>
                </div>
                <div style={styles.metadataRow}>
                  <span style={styles.metadataLabel}>CID:</span>
                  <span style={styles.metadataValue}>
                    {state.result.metadata.cid.slice(0, 20)}...
                  </span>
                </div>
                <div style={styles.metadataRow}>
                  <span style={styles.metadataLabel}>Data Hash:</span>
                  <span style={styles.metadataValue}>
                    {state.result.metadata.dataHash.slice(0, 20)}...
                  </span>
                </div>
                <div style={styles.metadataRow}>
                  <span style={styles.metadataLabel}>Exported:</span>
                  <span style={styles.metadataValue}>
                    {new Date(state.result.metadata.exportedAt).toLocaleString()}
                  </span>
                </div>
                {state.result.metadata.exporter && (
                  <div style={styles.metadataRow}>
                    <span style={styles.metadataLabel}>Exporter:</span>
                    <span style={styles.metadataValue}>
                      {state.result.metadata.exporter.slice(0, 14)}...
                    </span>
                  </div>
                )}
                <div style={styles.metadataRow}>
                  <span style={styles.metadataLabel}>Version:</span>
                  <span style={styles.metadataValue}>{state.result.metadata.version}</span>
                </div>
              </div>
            </div>
          )}

          <button style={styles.resetButton} onClick={reset}>
            {'[<-]'} Verify Another Image
          </button>
        </div>
      )}
    </div>
  );
};

// =============================================================================
// PNG Metadata Extraction
// =============================================================================

/**
 * Extract Portable Truth metadata from PNG tEXt chunk.
 */
function extractMetadataFromPng(pngData: Uint8Array): string | null {
  // PNG signature is 8 bytes
  let pos = 8;
  const keyword = 'D4DA-PortableTruth';

  while (pos < pngData.length) {
    const view = new DataView(pngData.buffer, pngData.byteOffset + pos, 8);
    const length = view.getUint32(0, false);
    const type = new TextDecoder().decode(pngData.subarray(pos + 4, pos + 8));

    if (type === 'tEXt') {
      // Read chunk data
      const chunkData = pngData.subarray(pos + 8, pos + 8 + length);

      // Find null terminator separating keyword from text
      let nullPos = 0;
      while (nullPos < chunkData.length && chunkData[nullPos] !== 0) {
        nullPos++;
      }

      const chunkKeyword = new TextDecoder().decode(chunkData.subarray(0, nullPos));

      if (chunkKeyword === keyword) {
        // Extract text after null terminator
        const text = new TextDecoder().decode(chunkData.subarray(nullPos + 1));
        return text;
      }
    }

    if (type === 'IEND') {
      break;
    }

    // Move to next chunk
    pos += 4 + 4 + length + 4;
  }

  return null;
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
  dropZone: {
    border: '2px dashed #444',
    borderRadius: '4px',
    padding: '24px',
    textAlign: 'center',
    cursor: 'pointer',
    transition: 'border-color 0.2s',
  },
  dropZoneIcon: {
    fontSize: '24px',
    color: '#4fc3f7',
    marginBottom: '8px',
  },
  dropZoneText: {
    color: '#e0e0e0',
    marginBottom: '4px',
  },
  dropZoneHint: {
    color: '#666',
    fontSize: '10px',
  },
  processing: {
    textAlign: 'center',
    padding: '24px',
  },
  spinner: {
    fontSize: '20px',
    color: '#4fc3f7',
    marginBottom: '8px',
    animation: 'pulse 1s infinite',
  },
  progress: {
    color: '#888',
  },
  resultContainer: {
    textAlign: 'center',
  },
  preview: {
    maxWidth: '100%',
    maxHeight: '200px',
    border: '1px solid #333',
    borderRadius: '4px',
    marginBottom: '12px',
  },
  successResult: {
    backgroundColor: 'rgba(76, 175, 80, 0.1)',
    border: '1px solid #4caf50',
    borderRadius: '4px',
    padding: '12px',
    marginBottom: '12px',
  },
  failedResult: {
    backgroundColor: 'rgba(244, 67, 54, 0.1)',
    border: '1px solid #f44336',
    borderRadius: '4px',
    padding: '12px',
    marginBottom: '12px',
  },
  pendingResult: {
    backgroundColor: 'rgba(255, 167, 38, 0.1)',
    border: '1px solid #ffa726',
    borderRadius: '4px',
    padding: '12px',
    marginBottom: '12px',
  },
  errorResult: {
    backgroundColor: 'rgba(244, 67, 54, 0.1)',
    border: '1px solid #f44336',
    borderRadius: '4px',
    padding: '12px',
    marginBottom: '12px',
  },
  resultIcon: {
    fontSize: '24px',
    marginBottom: '8px',
  },
  resultText: {
    fontWeight: 'bold',
    marginBottom: '4px',
  },
  resultSubtext: {
    color: '#888',
    fontSize: '11px',
  },
  metadataSection: {
    backgroundColor: '#2a2a2a',
    borderRadius: '4px',
    padding: '12px',
    marginBottom: '12px',
    textAlign: 'left',
  },
  metadataTitle: {
    fontWeight: 'bold',
    marginBottom: '8px',
    color: '#888',
    fontSize: '10px',
    textTransform: 'uppercase',
  },
  metadataGrid: {},
  metadataRow: {
    display: 'flex',
    marginBottom: '4px',
  },
  metadataLabel: {
    color: '#888',
    width: '80px',
    flexShrink: 0,
  },
  metadataValue: {
    color: '#e0e0e0',
    wordBreak: 'break-all',
  },
  resetButton: {
    fontFamily: 'monospace',
    fontSize: '12px',
    padding: '8px 16px',
    backgroundColor: '#2a2a2a',
    color: '#888',
    border: '1px solid #444',
    borderRadius: '2px',
    cursor: 'pointer',
  },
};

export default PortableTruthVerifier;
