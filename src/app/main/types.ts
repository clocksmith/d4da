import type { SeriesRoute } from './data-policy';

export type DataSource = SeriesRoute;

export interface LicenseInfo {
  type: 'cc0' | 'cc_by' | 'cc_by_sa' | 'api_tos' | 'public_domain' | 'unknown';
  shareable: boolean;
  url?: string;
}

export type DataSourceDef = {
  id: string;
  label: string;
  provider: string;
  params: Record<string, unknown>;
  category?: string;
  tags?: string[];
  supported: boolean;
  license?: LicenseInfo;
  sourceUrl?: string;
  limitations?: string[];
};

export type SeriesData = {
  id: string;
  label: string;
  timestamps: Float64Array;
  values: Float64Array;
  color: string;
  source: DataSource;
  peerId?: string;
  provider: string;
  license: LicenseInfo;
  pointCount: number;
  loadedAt?: number;
  note?: string;
};

export type FetchLogEntry = {
  id: string;
  seriesId: string;
  label: string;
  source: DataSource;
  peerId?: string;
  points: number;
  latencyMs: number;
  sizeBytes: number;
  timestamp: number;
  note?: string;
};

export type PeerStatus = {
  peerId: string;
  meshConnected: boolean;
  meshPeers: number;
  dhtReady: boolean;
  signalingConnected: boolean;
  networkPeers: number;
  networkPeerList: string[];
};

export type SourceMetadata = {
  sourceUrl?: string;
  provider?: string;
  method?: string;
  frequency: string;
  coverageStart: number;
  coverageEnd: number;
};
