import { canonicalize } from '../lib/signed-record';
import { deserializePacket, verifyDataPacket, type VerifiedDataPacket, type VerifiedSeriesData } from './verified-data';
import { timestamp } from '../catalog/types';

export interface SeriesRequest {
  seriesId: string;
  expectedHash?: string;
  expiresAt: number;
}

/** The application must store/resolve only this return value, never raw arrays. */
export async function acceptSeriesResponse(request: SeriesRequest, response: {
  from: string;
  seriesId: string;
  data: { timestamps: number[]; values: number[] } | null;
  packet?: VerifiedDataPacket;
}): Promise<VerifiedSeriesData | null> {
  try {
    if (!response.packet || !response.data || request.seriesId !== response.seriesId ||
        !Number.isFinite(request.expiresAt) || request.expiresAt <= Date.now()) return null;
    const packet = structuredClone(response.packet);
    const arrays = structuredClone(response.data);
    if (packet.senderPeerId !== response.from || (request.expectedHash && packet.hash !== request.expectedHash)) return null;
    const parsed = deserializePacket(packet);
    if (!parsed || parsed.seriesId !== request.seriesId ||
        canonicalize({ timestamps: parsed.timestamps, values: parsed.values }) !== canonicalize(arrays)) return null;
    const result = await verifyDataPacket(packet);
    if (!result.valid || request.expiresAt <= Date.now()) return null;
    return { ...parsed, contentHash: packet.hash, hashVersion: packet.hashVersion,
      proof: packet.proof, attestation: packet.attestation, createdAt: timestamp(Date.now()) };
  } catch {
    return null;
  }
}
