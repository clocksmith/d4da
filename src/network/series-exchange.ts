import type { PeerId } from '../catalog/types';
import { acceptSeriesResponse, type SeriesRequest } from './series-acceptance';
import { serializeForTransfer, verifiedDataRegistry, type VerifiedDataPacket, type VerifiedSeriesData } from './verified-data';
import type { MeshSignaling } from './mesh-signaling';

type Response = { timestamps: number[]; values: number[]; peerId: string };
type Pending = SeriesRequest & { peers: Set<string>; resolve: (value: Response | null) => void; timer: ReturnType<typeof setTimeout> };

/** The explorer's one peer acceptance owner; callers only receive verified arrays. */
export class SeriesExchange {
  private pending = new Map<string, Pending>();
  private detach: () => void;
  constructor(readonly mesh: MeshSignaling, readonly peerId: PeerId,
    readonly canShare: (seriesId: string) => boolean,
    readonly registry: Pick<typeof verifiedDataRegistry, 'getBySeries' | 'store'> = verifiedDataRegistry,
    readonly canServe: (seriesId: string) => boolean = canShare) {
    this.detach = mesh.setSeriesHandlers({
      onDataRequest: (from, seriesId, msgId) => this.serve(from, seriesId, msgId),
      onDataResponse: (from, seriesId, data, msgId, packet) => { void this.accept(from, seriesId, data, msgId, packet); },
    });
  }
  request(seriesId: string, options: { timeoutMs?: number; expectedHash?: string; peers?: PeerId[] } = {}): Promise<Response | null> {
    const peers = new Set(options.peers ?? this.mesh.getConnectedPeers());
    if (!peers.size || !this.canShare(seriesId)) return Promise.resolve(null);
    const timeoutMs = options.timeoutMs ?? 5000;
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30000) throw new Error('Invalid series request timeout');
    const msgId = crypto.randomUUID();
    return new Promise(resolve => {
      const timer = setTimeout(() => { this.pending.delete(msgId); resolve(null); }, timeoutMs);
      this.pending.set(msgId, { seriesId, expectedHash: options.expectedHash,
        expiresAt: Date.now() + timeoutMs, peers, resolve, timer });
      this.mesh.requestData(seriesId, msgId, [...peers]);
    });
  }
  private serve(from: PeerId, seriesId: string, msgId: string) {
    const data = this.registry.getBySeries(seriesId);
    if (!this.canShare(seriesId) || !this.canServe(seriesId) || !data?.attestation.shareable || !data.proof || data.hashVersion !== 'jcs-v2') {
      this.mesh.sendDataResponse(from, seriesId, msgId, null); return;
    }
    this.mesh.sendDataResponse(from, seriesId, msgId, { timestamps: data.timestamps, values: data.values }, serializeForTransfer(data, this.peerId));
  }
  private async accept(from: PeerId, seriesId: string, data: { timestamps: number[]; values: number[] } | null,
    msgId: string, packet?: VerifiedDataPacket) {
    const request = this.pending.get(msgId);
    if (!request || !request.peers.has(from) || !this.canShare(seriesId)) return;
    const accepted: VerifiedSeriesData | null = await acceptSeriesResponse(request, { from, seriesId, data, packet });
    if (!accepted || this.pending.get(msgId) !== request || !this.canShare(seriesId)) return;
    clearTimeout(request.timer); this.pending.delete(msgId);
    try {
      this.registry.store(accepted);
      request.resolve({ timestamps: accepted.timestamps, values: accepted.values, peerId: from });
    } catch { request.resolve(null); }
  }
  close() {
    this.detach();
    for (const request of this.pending.values()) { clearTimeout(request.timer); request.resolve(null); }
    this.pending.clear();
  }
}
