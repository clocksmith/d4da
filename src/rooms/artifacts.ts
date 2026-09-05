import { digestBytes } from '../lib/signed-record';
import type { ChunkManifest } from './types';
import { requireHash } from './types';
import type { RoomStore } from './store';

export const MAX_ARTIFACT_BYTES = 64 * 1024 * 1024;
export const DEFAULT_CHUNK_BYTES = 1024 * 1024;

export function validateManifest(manifest: ChunkManifest, ceiling = MAX_ARTIFACT_BYTES): void {
  requireHash(manifest.hash);
  if (!Number.isSafeInteger(manifest.sizeBytes) || manifest.sizeBytes <= 0 || manifest.sizeBytes > ceiling ||
      !Array.isArray(manifest.chunks) || !manifest.chunks.length || manifest.chunks.length > 8192 ||
      !['canonical-json', 'doppler-pack'].includes(manifest.encoding)) throw new Error('Invalid artifact manifest');
  let total = 0;
  for (const chunk of manifest.chunks) {
    requireHash(chunk.hash);
    if (!Number.isSafeInteger(chunk.sizeBytes) || chunk.sizeBytes <= 0 || chunk.sizeBytes > DEFAULT_CHUNK_BYTES) {
      throw new Error('Invalid chunk size');
    }
    total += chunk.sizeBytes;
  }
  if (total !== manifest.sizeBytes) throw new Error('Manifest size mismatch');
}

export async function makeArtifact(bytes: Uint8Array, encoding: ChunkManifest['encoding'] = 'canonical-json',
  chunkBytes = DEFAULT_CHUNK_BYTES): Promise<{ manifest: ChunkManifest; artifacts: Map<string, Uint8Array> }> {
  if (!Number.isSafeInteger(chunkBytes) || chunkBytes < 1024 || chunkBytes > DEFAULT_CHUNK_BYTES ||
      bytes.byteLength > MAX_ARTIFACT_BYTES || !bytes.byteLength) throw new Error('Artifact bounds exceeded');
  bytes = new Uint8Array(bytes);
  const chunks: ChunkManifest['chunks'] = [];
  const artifacts = new Map<string, Uint8Array>();
  for (let offset = 0; offset < bytes.length; offset += chunkBytes) {
    const part = bytes.slice(offset, offset + chunkBytes);
    const hash = await digestBytes(part);
    chunks.push({ hash, sizeBytes: part.length });
    artifacts.set(hash, part);
  }
  const hash = await digestBytes(bytes);
  artifacts.set(hash, new Uint8Array(bytes));
  return { manifest: { hash, sizeBytes: bytes.length, chunks, encoding }, artifacts };
}

export async function reconstruct(manifest: ChunkManifest, store: RoomStore): Promise<Uint8Array> {
  validateManifest(manifest);
  const complete = await store.getBytes(manifest.hash);
  if (complete && complete.length === manifest.sizeBytes && await digestBytes(complete) === manifest.hash) return complete;
  const bytes = new Uint8Array(manifest.sizeBytes);
  let offset = 0;
  for (const chunk of manifest.chunks) {
    const part = await store.getBytes(chunk.hash);
    if (!part || part.length !== chunk.sizeBytes || await digestBytes(part) !== chunk.hash) {
      throw new Error('Missing or corrupt chunk: ' + chunk.hash);
    }
    bytes.set(part, offset);
    offset += part.length;
  }
  if (await digestBytes(bytes) !== manifest.hash) throw new Error('Reconstructed artifact digest mismatch');
  await store.putBytes(manifest.hash, bytes);
  return bytes;
}
