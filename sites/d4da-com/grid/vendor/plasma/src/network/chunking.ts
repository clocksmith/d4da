import type { ArtifactRef, ChunkInputPayload, ContentHash } from "../../contracts/distributed-compute-task.v0.js";
import { bytesToBase64 } from "./canonical.js";
import { assertHashEqual, sha256Bytes } from "./hash.js";

export async function chunkArtifactBytes(input: {
  assignmentId: string;
  chunkId: string;
  artifact: ArtifactRef;
  bytes: Uint8Array;
  maxMessageBytes: number;
}): Promise<ChunkInputPayload[]> {
  if (input.maxMessageBytes <= 0) throw new Error("maxMessageBytes must be positive");
  const out: ChunkInputPayload[] = [];
  for (let offset = 0; offset < input.bytes.length; offset += input.maxMessageBytes) {
    const slice = input.bytes.slice(offset, Math.min(input.bytes.length, offset + input.maxMessageBytes));
    out.push({
      assignmentId: input.assignmentId,
      chunkId: input.chunkId,
      artifactRef: input.artifact.refId,
      byteOffset: offset,
      bytesBase64: bytesToBase64(slice),
      bytesHash: await sha256Bytes(slice),
      final: offset + slice.length >= input.bytes.length,
    });
  }
  if (out.length === 0) {
    out.push({
      assignmentId: input.assignmentId,
      chunkId: input.chunkId,
      artifactRef: input.artifact.refId,
      byteOffset: 0,
      bytesBase64: "",
      bytesHash: await sha256Bytes(new Uint8Array()),
      final: true,
    });
  }
  return out;
}

export class ArtifactAssembler {
  private readonly parts = new Map<number, Uint8Array>();
  private finalSeen = false;

  async add(offset: number, bytes: Uint8Array, hash: ContentHash): Promise<void> {
    if (hash.algorithm !== "sha256") throw new Error("only sha256 chunks are supported by the reference assembler");
    assertHashEqual(await sha256Bytes(bytes), hash, `artifact chunk at offset ${offset}`);
    this.parts.set(offset, bytes);
  }

  markFinal(): void {
    this.finalSeen = true;
  }

  complete(): boolean {
    return this.finalSeen;
  }

  assemble(): Uint8Array {
    if (!this.finalSeen) throw new Error("artifact is not complete");
    const offsets = Array.from(this.parts.keys()).sort((a, b) => a - b);
    let expected = 0;
    let total = 0;
    for (const offset of offsets) {
      if (offset !== expected) throw new Error(`missing bytes at offset ${expected}`);
      const part = this.parts.get(offset)!;
      expected += part.length;
      total += part.length;
    }
    const out = new Uint8Array(total);
    let cursor = 0;
    for (const offset of offsets) {
      const part = this.parts.get(offset)!;
      out.set(part, cursor);
      cursor += part.length;
    }
    return out;
  }
}
