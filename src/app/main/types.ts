import type { SeriesRoute } from './data-policy';

export type DataSource = SeriesRoute;

import type { LicenseInfo } from '../../data/source-registry';
export type { LicenseInfo, DataSourceDef } from '../../data/source-registry';

export type SeriesData = {
  id: string;
  label: string;
  unit?: string;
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
  capturedSource?: { hash: string; url?: string; capturedAt?: string; transformation?: string };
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
