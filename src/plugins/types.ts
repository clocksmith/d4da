/**
 * Plugin System Types
 *
 * Type definitions for the D4DA plugin ecosystem.
 * Plugins run in sandboxed iframes and communicate via postMessage.
 */

import type { FeedId, FeedMetadata, Address } from '../catalog/types';

// =============================================================================
// Core Types
// =============================================================================

/** Unique plugin identifier */
export type PluginId = string & { readonly __brand: 'PluginId' };

/** Plugin version (semver) */
export type PluginVersion = string & { readonly __brand: 'PluginVersion' };

/** Create a PluginId */
export function pluginId(id: string): PluginId {
  if (!/^[a-z0-9-]+$/.test(id)) {
    throw new Error('Plugin ID must be lowercase alphanumeric with hyphens');
  }
  return id as PluginId;
}

/** Create a PluginVersion */
export function pluginVersion(version: string): PluginVersion {
  if (!/^\d+\.\d+\.\d+(-[a-z0-9.]+)?$/.test(version)) {
    throw new Error('Version must be semver format (e.g., 1.0.0)');
  }
  return version as PluginVersion;
}

// =============================================================================
// Plugin Manifest
// =============================================================================

/** Plugin permissions */
export type PluginPermission =
  | 'data:read'        // Read feed data
  | 'data:write'       // Write/publish data (future)
  | 'render:canvas'    // Access canvas for rendering
  | 'render:dom'       // Access DOM manipulation
  | 'ui:toast'         // Show toast notifications
  | 'ui:modal'         // Open modal dialogs
  | 'ui:prompt'        // Show input prompts
  | 'storage:local'    // Access local storage
  | 'network:fetch';   // Make network requests

/** Plugin pricing model (Base L2 only) */
export interface PluginPricing {
  type: 'free' | 'one_time' | 'subscription';
  amount?: number;
  currency?: 'wei' | 'usd';  // Base L2 only - no sats
  period?: 'monthly' | 'yearly';
}

/** Plugin manifest (package.json-like) */
export interface PluginManifest {
  /** Unique identifier */
  id: PluginId;
  /** Display name */
  name: string;
  /** Version (semver) */
  version: PluginVersion;
  /** Author address or name */
  author: string;
  /** Short description */
  description: string;
  /** Entry point file */
  entry: string;
  /** Required permissions */
  permissions: PluginPermission[];
  /** Pricing model */
  pricing: PluginPricing;
  /** Icon URL (optional) */
  icon?: string;
  /** Preview image URLs */
  previews?: string[];
  /** Category */
  category?: 'visualization' | 'analysis' | 'export' | 'utility';
  /** Tags for search */
  tags?: string[];
  /** Minimum D4DA version required */
  minHostVersion?: string;
}

// =============================================================================
// Data Types
// =============================================================================

/** Data frame returned from queries */
export interface DataFrame {
  /** Column names */
  columns: string[];
  /** Column types */
  types: ('float64' | 'string' | 'int64' | 'boolean' | 'timestamp')[];
  /** Row count */
  rowCount: number;
  /** Column data (typed arrays or string arrays) */
  data: Record<string, Float64Array | Int32Array | string[] | boolean[]>;
  /** Get column as Float64Array */
  getFloat64(column: string): Float64Array | null;
  /** Get column as string array */
  getStrings(column: string): string[] | null;
}

/** Single data row */
export interface DataRow {
  timestamp: number;
  value: number;
  metadata?: Record<string, unknown>;
}

/** Query options */
export interface QueryOptions {
  /** Start timestamp (Unix ms) */
  start?: number;
  /** End timestamp (Unix ms) */
  end?: number;
  /** Maximum rows to return */
  limit?: number;
  /** Columns to select */
  columns?: string[];
  /** Order by column */
  orderBy?: string;
  /** Order direction */
  orderDirection?: 'asc' | 'desc';
}

// =============================================================================
// Rendering Types
// =============================================================================

/** Viewport bounds */
export interface Viewport {
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
}

/** Frame callback */
export type FrameCallback = (timestamp: number, deltaTime: number) => void;

/** Animation frame handle */
export interface FrameHandle {
  cancel(): void;
}

// =============================================================================
// UI Types
// =============================================================================

/** Toast notification type */
export type ToastType = 'info' | 'success' | 'warning' | 'error';

/** Prompt options */
export interface PromptOptions {
  title: string;
  message?: string;
  placeholder?: string;
  defaultValue?: string;
  type?: 'text' | 'number' | 'password';
}

/** Modal handle */
export interface ModalHandle {
  close(): void;
  onClose(callback: () => void): void;
}

// =============================================================================
// Plugin SDK Interface
// =============================================================================

/** Unsubscribe function */
export type Unsubscribe = () => void;

/** The Plugin SDK exposed to plugins */
export interface PluginSDK {
  /** Data access APIs */
  data: {
    /** Query a feed */
    query(feedId: FeedId, options?: QueryOptions): Promise<DataFrame>;
    /** Subscribe to live updates */
    subscribe(feedId: FeedId, callback: (row: DataRow) => void): Unsubscribe;
    /** List available feeds */
    listFeeds(): Promise<FeedMetadata[]>;
    /** Get feed metadata */
    getFeed(feedId: FeedId): Promise<FeedMetadata | null>;
  };

  /** Rendering APIs */
  render: {
    /** Get the canvas element */
    getCanvas(): HTMLCanvasElement;
    /** Get 2D rendering context */
    getContext2D(): CanvasRenderingContext2D | null;
    /** Request animation frame */
    requestFrame(callback: FrameCallback): FrameHandle;
    /** Get current viewport (async - fetches from host) */
    getViewport(): Promise<Viewport>;
    /** Set viewport */
    setViewport(viewport: Viewport): Promise<void>;
    /** Get canvas dimensions */
    getDimensions(): { width: number; height: number };
    /** Set canvas dimensions */
    setDimensions(width: number, height: number): void;
  };

  /** UI APIs */
  ui: {
    /** Show toast notification */
    toast(message: string, type?: ToastType): void;
    /** Show input prompt */
    prompt(options: PromptOptions): Promise<string | null>;
    /** Open modal dialog */
    modal(content: HTMLElement | string): ModalHandle;
    /** Show loading indicator */
    showLoading(message?: string): void;
    /** Hide loading indicator */
    hideLoading(): void;
  };

  /** Plugin metadata */
  meta: {
    /** Plugin ID */
    id: PluginId;
    /** Plugin version */
    version: PluginVersion;
    /** Plugin name */
    name: string;
    /** Author */
    author: string;
    /** Host version */
    hostVersion: string;
  };

  /** Storage APIs (if permitted) */
  storage?: {
    /** Get stored value */
    get<T>(key: string): Promise<T | null>;
    /** Set stored value */
    set<T>(key: string, value: T): Promise<void>;
    /** Remove stored value */
    remove(key: string): Promise<void>;
    /** Clear all stored values */
    clear(): Promise<void>;
  };

  /** Event subscription */
  on(event: PluginEvent, callback: (data: unknown) => void): Unsubscribe;
}

/** Plugin events */
export type PluginEvent =
  | 'viewport:change'
  | 'data:update'
  | 'theme:change'
  | 'resize'
  | 'focus'
  | 'blur';

// =============================================================================
// Plugin Lifecycle
// =============================================================================

/** Plugin state */
export type PluginState =
  | 'loading'
  | 'initializing'
  | 'ready'
  | 'error'
  | 'suspended'
  | 'destroyed';

/** Plugin instance info */
export interface PluginInstance {
  /** Instance ID */
  instanceId: string;
  /** Plugin manifest */
  manifest: PluginManifest;
  /** Current state */
  state: PluginState;
  /** Error message (if state is 'error') */
  error?: string;
  /** Load timestamp */
  loadedAt: number;
  /** Last activity timestamp */
  lastActivityAt: number;
}

/** Plugin definition (what plugins export) */
export interface PluginDefinition {
  /** Called when plugin is initialized */
  init(sdk: PluginSDK): Promise<void> | void;
  /** Called when plugin is destroyed */
  destroy?(): Promise<void> | void;
  /** Called when plugin is suspended (tab hidden) */
  suspend?(): void;
  /** Called when plugin is resumed */
  resume?(): void;
  /** Called when viewport changes */
  onViewportChange?(viewport: Viewport): void;
  /** Called when data updates */
  onDataUpdate?(feedId: FeedId, row: DataRow): void;
}

// =============================================================================
// Message Protocol
// =============================================================================

/** Message types for host <-> plugin communication */
export type MessageType =
  // Host -> Plugin
  | 'init'
  | 'destroy'
  | 'suspend'
  | 'resume'
  | 'viewport-change'
  | 'data-update'
  | 'response'
  // Plugin -> Host
  | 'ready'
  | 'error'
  | 'request'
  | 'toast'
  | 'log';

/** Base message structure */
export interface PluginMessage {
  type: MessageType;
  id: string;
  payload: unknown;
}

/** Request message from plugin to host */
export interface PluginRequest extends PluginMessage {
  type: 'request';
  payload: {
    method: string;
    args: unknown[];
  };
}

/** Response message from host to plugin */
export interface PluginResponse extends PluginMessage {
  type: 'response';
  payload: {
    requestId: string;
    success: boolean;
    result?: unknown;
    error?: string;
  };
}

// =============================================================================
// Registry Types
// =============================================================================

/** Plugin registry entry (for marketplace) */
export interface PluginRegistryEntry {
  manifest: PluginManifest;
  /** Download URL */
  downloadUrl: string;
  /** Publisher address */
  publisher: Address;
  /** Publish timestamp */
  publishedAt: number;
  /** Update timestamp */
  updatedAt: number;
  /** Download count */
  downloads: number;
  /** Average rating (1-5) */
  rating: number;
  /** Number of ratings */
  ratingCount: number;
  /** Verified by platform */
  verified: boolean;
}

/** Installed plugin info */
export interface InstalledPlugin {
  manifest: PluginManifest;
  /** Installation timestamp */
  installedAt: number;
  /** Whether updates are available */
  updateAvailable: boolean;
  /** Latest available version */
  latestVersion?: PluginVersion;
  /** Plugin bundle (code) */
  bundle: string;
}
