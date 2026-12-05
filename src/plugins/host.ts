/**
 * Plugin Host
 *
 * Manages plugin lifecycle, sandboxing, and communication.
 * Plugins run in isolated iframes with restricted permissions.
 */

import type {
  PluginId,
  PluginManifest,
  PluginInstance,
  PluginState,
  PluginMessage,
  PluginRequest,
  PluginResponse,
  PluginPermission,
  InstalledPlugin,
  Viewport,
  DataFrame,
  DataRow,
  QueryOptions,
  PromptOptions,
  Unsubscribe,
} from './types';
import type { FeedId, FeedMetadata } from '../catalog/types';
import { catalog, DataCatalog } from '../catalog';
import type { DatabaseService } from '../lib/db';

// =============================================================================
// Constants
// =============================================================================

/**
 * Sandbox attributes for plugin iframes.
 * SECURITY: Do NOT add 'allow-same-origin' - it enables sandbox escape.
 * Without 'allow-same-origin', the iframe has a unique opaque origin.
 */
const SANDBOX_ATTRIBUTES = [
  'allow-scripts',
  // NOTE: 'allow-same-origin' removed for security - enables parent DOM access
].join(' ');

const HOST_ORIGIN = typeof window !== 'undefined' ? window.location.origin : '';

/** Maximum bundle size in bytes (10MB) */
const MAX_BUNDLE_SIZE = 10 * 1024 * 1024;

/** Valid plugin permissions */
const VALID_PERMISSIONS: readonly PluginPermission[] = [
  'data:read',
  'data:write',
  'render:canvas',
  'render:dom',
  'ui:toast',
  'ui:modal',
  'ui:prompt',
  'storage:local',
  'network:fetch',
] as const;

// =============================================================================
// Message Validation
// =============================================================================

/** Valid message types from plugins */
const VALID_MESSAGE_TYPES = ['ready', 'error', 'request', 'toast', 'log'] as const;
type ValidMessageType = typeof VALID_MESSAGE_TYPES[number];

/**
 * Validate that an incoming message is a valid PluginMessage.
 * SECURITY: Prevents malformed messages from crashing the system.
 */
function isValidPluginMessage(data: unknown): data is PluginMessage {
  if (!data || typeof data !== 'object') {
    return false;
  }

  const msg = data as Record<string, unknown>;

  // Check required fields
  if (typeof msg.type !== 'string' || typeof msg.id !== 'string') {
    return false;
  }

  // Check type is valid
  if (!VALID_MESSAGE_TYPES.includes(msg.type as ValidMessageType)) {
    return false;
  }

  // Payload can be anything (including null/undefined)
  return true;
}

// =============================================================================
// Types
// =============================================================================

interface PluginFrame {
  iframe: HTMLIFrameElement;
  instance: PluginInstance;
  messageHandler: (event: MessageEvent) => void;
  dataSubscriptions: Map<FeedId, Unsubscribe>;
  // Event-based ready resolution (replaces polling)
  readyResolver?: () => void;
  readyRejecter?: (error: Error) => void;
}

interface HostCallbacks {
  onToast?: (message: string, type: string) => void;
  onPrompt?: (options: PromptOptions) => Promise<string | null>;
  onModal?: (content: string) => { close: () => void };
  onPluginStateChange?: (instance: PluginInstance) => void;
}

// =============================================================================
// Plugin Host Class
// =============================================================================

/**
 * Manages plugin instances in sandboxed iframes.
 */
export class PluginHost {
  private plugins: Map<string, PluginFrame> = new Map();
  private installedPlugins: Map<PluginId, InstalledPlugin> = new Map();
  private catalog: DataCatalog;
  private callbacks: HostCallbacks;
  private viewport: Viewport = { xMin: 0, xMax: 1000, yMin: 0, yMax: 100 };
  private database?: DatabaseService;

  constructor(options: {
    catalog?: DataCatalog;
    callbacks?: HostCallbacks;
  } = {}) {
    this.catalog = options.catalog ?? catalog;
    this.callbacks = options.callbacks ?? {};
  }

  setDatabase(service: DatabaseService): () => void {
    this.database = service;
    return () => { if (this.database === service) this.database = undefined; };
  }

  // ---------------------------------------------------------------------------
  // Plugin Installation
  // ---------------------------------------------------------------------------

  /**
   * Install a plugin from its manifest and bundle.
   */
  async install(manifest: PluginManifest, bundle: string): Promise<void> {
    // Validate manifest
    this.validateManifest(manifest);

    // Validate bundle size
    if (bundle.length > MAX_BUNDLE_SIZE) {
      throw new Error(`Bundle size exceeds limit: ${bundle.length} bytes > ${MAX_BUNDLE_SIZE} bytes (10MB)`);
    }

    // Store installed plugin
    this.installedPlugins.set(manifest.id, {
      manifest,
      installedAt: Date.now(),
      updateAvailable: false,
      bundle,
    });
  }

  /**
   * Uninstall a plugin.
   */
  async uninstall(pluginId: PluginId): Promise<void> {
    // Destroy any running instances
    for (const [instanceId, frame] of this.plugins) {
      if (frame.instance.manifest.id === pluginId) {
        await this.destroy(instanceId);
      }
    }

    this.installedPlugins.delete(pluginId);
  }

  /**
   * Get installed plugins.
   */
  getInstalled(): InstalledPlugin[] {
    return Array.from(this.installedPlugins.values());
  }

  /**
   * Check if a plugin is installed.
   */
  isInstalled(pluginId: PluginId): boolean {
    return this.installedPlugins.has(pluginId);
  }

  // ---------------------------------------------------------------------------
  // Plugin Lifecycle
  // ---------------------------------------------------------------------------

  /**
   * Load and initialize a plugin instance.
   */
  async load(
    pluginId: PluginId,
    container: HTMLElement
  ): Promise<string> {
    const installed = this.installedPlugins.get(pluginId);
    if (!installed) {
      throw new Error(`Plugin not installed: ${pluginId}`);
    }

    const instanceId = this.generateInstanceId();
    const manifest = installed.manifest;

    // Create iframe
    const iframe = this.createIframe(container, manifest);

    // Create instance tracking
    const instance: PluginInstance = {
      instanceId,
      manifest,
      state: 'loading',
      loadedAt: Date.now(),
      lastActivityAt: Date.now(),
    };

    // Message handler for this instance
    // SECURITY: Validates message source and structure
    const messageHandler = (event: MessageEvent) => {
      // Verify message is from our iframe
      if (event.source !== iframe.contentWindow) {
        return;
      }

      // Validate message structure before processing
      if (!isValidPluginMessage(event.data)) {
        console.warn('[PluginHost] Invalid message structure from plugin:', event.data);
        return;
      }

      this.handlePluginMessage(instanceId, event.data);
    };

    window.addEventListener('message', messageHandler);

    // Store frame info
    const frame: PluginFrame = {
      iframe,
      instance,
      messageHandler,
      dataSubscriptions: new Map(),
    };
    this.plugins.set(instanceId, frame);

    // Inject plugin code
    this.injectPluginCode(iframe, installed, instanceId);

    // Wait for ready
    await this.waitForReady(instanceId);

    return instanceId;
  }

  /**
   * Destroy a plugin instance.
   */
  async destroy(instanceId: string): Promise<void> {
    const frame = this.plugins.get(instanceId);
    if (!frame) {
      return;
    }

    // Update state
    this.updateState(instanceId, 'destroyed');

    // Send destroy message
    this.sendToPlugin(instanceId, {
      type: 'destroy',
      id: this.generateMessageId(),
      payload: null,
    });

    // Clean up subscriptions
    for (const unsubscribe of frame.dataSubscriptions.values()) {
      unsubscribe();
    }

    // Remove message handler
    window.removeEventListener('message', frame.messageHandler);

    // Remove iframe
    frame.iframe.remove();

    // Remove from map
    this.plugins.delete(instanceId);
  }

  /**
   * Suspend a plugin (when tab is hidden).
   */
  suspend(instanceId: string): void {
    const frame = this.plugins.get(instanceId);
    if (!frame || frame.instance.state !== 'ready') {
      return;
    }

    this.updateState(instanceId, 'suspended');
    this.sendToPlugin(instanceId, {
      type: 'suspend',
      id: this.generateMessageId(),
      payload: null,
    });
  }

  /**
   * Resume a suspended plugin.
   */
  resume(instanceId: string): void {
    const frame = this.plugins.get(instanceId);
    if (!frame || frame.instance.state !== 'suspended') {
      return;
    }

    this.updateState(instanceId, 'ready');
    this.sendToPlugin(instanceId, {
      type: 'resume',
      id: this.generateMessageId(),
      payload: null,
    });
  }

  /**
   * Get plugin instance info.
   */
  getInstance(instanceId: string): PluginInstance | null {
    return this.plugins.get(instanceId)?.instance ?? null;
  }

  /**
   * Get all running instances.
   */
  getInstances(): PluginInstance[] {
    return Array.from(this.plugins.values()).map((f) => f.instance);
  }

  // ---------------------------------------------------------------------------
  // Viewport Management
  // ---------------------------------------------------------------------------

  /**
   * Set the current viewport.
   */
  setViewport(viewport: Viewport): void {
    this.viewport = viewport;

    // Notify all plugins
    for (const instanceId of this.plugins.keys()) {
      this.sendToPlugin(instanceId, {
        type: 'viewport-change',
        id: this.generateMessageId(),
        payload: viewport,
      });
    }
  }

  /**
   * Get the current viewport.
   */
  getViewport(): Viewport {
    return this.viewport;
  }

  // ---------------------------------------------------------------------------
  // Private: Iframe Management
  // ---------------------------------------------------------------------------

  private createIframe(container: HTMLElement, manifest: PluginManifest): HTMLIFrameElement {
    const iframe = document.createElement('iframe');
    iframe.sandbox.value = SANDBOX_ATTRIBUTES;
    iframe.style.width = '100%';
    iframe.style.height = '100%';
    iframe.style.border = 'none';
    iframe.style.background = 'transparent';
    iframe.title = `Plugin: ${manifest.name}`;

    container.appendChild(iframe);
    return iframe;
  }

  private injectPluginCode(
    iframe: HTMLIFrameElement,
    plugin: InstalledPlugin,
    instanceId: string
  ): void {
    const manifest = plugin.manifest;
    const doc = iframe.contentDocument;
    if (!doc) {
      throw new Error('Cannot access iframe document');
    }

    // Build the HTML content
    const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${manifest.name}</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    html, body { width: 100%; height: 100%; overflow: hidden; }
    body { background: transparent; font-family: monospace; }
    #plugin-canvas { width: 100%; height: 100%; display: block; }
  </style>
</head>
<body>
  <script>
    // Plugin SDK bootstrap
    window.__D4DA_PLUGIN_INIT__ = ${JSON.stringify({
      instanceId,
      pluginId: manifest.id,
      pluginName: manifest.name,
      pluginVersion: manifest.version,
      pluginAuthor: manifest.author,
      hostOrigin: HOST_ORIGIN,
      permissions: manifest.permissions,
    })};
  </script>
  <script type="module">
    ${this.getSDKBootstrap()}
    ${plugin.bundle}
  </script>
</body>
</html>`;

    doc.open();
    doc.write(html);
    doc.close();
  }

  private getSDKBootstrap(): string {
    // Complete SDK bootstrap code with all features
    return `
// SDK Bootstrap
const initData = window.__D4DA_PLUGIN_INIT__;
const pendingRequests = new Map();
const eventListeners = new Map();
const dataSubscriptions = new Map();

// Generate unique ID
function genId() {
  return Date.now().toString(36) + Math.random().toString(36).substr(2);
}

// Send message to host
function send(type, payload) {
  window.parent.postMessage({ type, id: genId(), payload }, initData.hostOrigin);
}

// Request with response
function request(method, ...args) {
  return new Promise((resolve, reject) => {
    const id = genId();
    pendingRequests.set(id, { resolve, reject });
    window.parent.postMessage({
      type: 'request',
      id,
      payload: { method, args }
    }, initData.hostOrigin);
    setTimeout(() => {
      if (pendingRequests.has(id)) {
        pendingRequests.delete(id);
        reject(new Error('Request timeout'));
      }
    }, 30000);
  });
}

// Emit event to listeners
function emitEvent(event, data) {
  const listeners = eventListeners.get(event);
  if (listeners) {
    listeners.forEach(cb => {
      try { cb(data); } catch (e) { console.error('[SDK] Event handler error:', e); }
    });
  }
}

// Handle messages from host
window.addEventListener('message', (e) => {
  if (e.origin !== initData.hostOrigin) return;
  const msg = e.data;
  if (!msg || !msg.type) return;

  switch (msg.type) {
    case 'response':
      const pending = pendingRequests.get(msg.payload.requestId);
      if (pending) {
        pendingRequests.delete(msg.payload.requestId);
        if (msg.payload.success) pending.resolve(msg.payload.result);
        else pending.reject(new Error(msg.payload.error));
      }
      break;
    case 'viewport-change':
      emitEvent('viewport:change', msg.payload);
      break;
    case 'data-update':
      emitEvent('data:update', msg.payload);
      // Route to specific feed subscribers
      const update = msg.payload;
      if (update && update.feedId) {
        const subs = dataSubscriptions.get(update.feedId);
        if (subs) subs.forEach(cb => { try { cb(update.row); } catch (e) { console.error(e); } });
      }
      break;
    case 'destroy':
      emitEvent('blur', null);
      break;
    case 'suspend':
      emitEvent('blur', null);
      break;
    case 'resume':
      emitEvent('focus', null);
      break;
    case 'modal-close':
      emitEvent('modal:close', msg.payload);
      break;
  }
});

// Create canvas
const canvas = document.createElement('canvas');
canvas.id = 'plugin-canvas';
document.body.appendChild(canvas);

// Check permission helper
function hasPermission(perm) {
  return initData.permissions.includes(perm);
}

function requirePermission(perm) {
  if (!hasPermission(perm)) throw new Error('Permission denied: ' + perm);
}

// Build SDK
window.d4da = {
  data: {
    query: (feedId, opts) => {
      requirePermission('data:read');
      return request('data.query', feedId, opts);
    },
    listFeeds: () => {
      requirePermission('data:read');
      return request('data.listFeeds');
    },
    getFeed: (feedId) => {
      requirePermission('data:read');
      return request('data.getFeed', feedId);
    },
    subscribe: (feedId, callback) => {
      requirePermission('data:read');
      // Request subscription from host
      request('data.subscribe', feedId).catch(e => console.error('[SDK] Subscribe error:', e));
      // Track local callback
      if (!dataSubscriptions.has(feedId)) dataSubscriptions.set(feedId, new Set());
      dataSubscriptions.get(feedId).add(callback);
      // Return unsubscribe function
      return () => {
        const subs = dataSubscriptions.get(feedId);
        if (subs) {
          subs.delete(callback);
          if (subs.size === 0) dataSubscriptions.delete(feedId);
        }
      };
    }
  },
  render: {
    getCanvas: () => { requirePermission('render:canvas'); return canvas; },
    getContext2D: () => { requirePermission('render:canvas'); return canvas.getContext('2d'); },
    requestFrame: (cb) => {
      requirePermission('render:canvas');
      let id = null;
      let last = 0;
      const tick = (ts) => { cb(ts, ts - last); last = ts; id = requestAnimationFrame(tick); };
      id = requestAnimationFrame(tick);
      return { cancel: () => cancelAnimationFrame(id) };
    },
    getViewport: () => { requirePermission('render:canvas'); return request('render.getViewport'); },
    setViewport: (v) => { requirePermission('render:canvas'); return request('render.setViewport', v); },
    getDimensions: () => { requirePermission('render:canvas'); return { width: canvas.width, height: canvas.height }; },
    setDimensions: (w, h) => { requirePermission('render:canvas'); canvas.width = w; canvas.height = h; }
  },
  ui: {
    toast: (msg, type) => { requirePermission('ui:toast'); send('toast', { message: msg, type: type || 'info' }); },
    prompt: (opts) => { requirePermission('ui:prompt'); return request('ui.prompt', opts); },
    modal: (content) => {
      requirePermission('ui:modal');
      const modalId = genId();
      const htmlContent = typeof content === 'string' ? content : content.outerHTML;
      request('ui.modal', { id: modalId, content: htmlContent }).catch(e => console.error('[SDK] Modal error:', e));
      let onCloseCallback = null;
      // Listen for modal close
      const handler = (data) => { if (data && data.id === modalId) { if (onCloseCallback) onCloseCallback(); } };
      if (!eventListeners.has('modal:close')) eventListeners.set('modal:close', new Set());
      eventListeners.get('modal:close').add(handler);
      return {
        close: () => { request('ui.modal.close', modalId).catch(() => {}); eventListeners.get('modal:close')?.delete(handler); },
        onClose: (cb) => { onCloseCallback = cb; }
      };
    },
    showLoading: (msg) => { requirePermission('ui:toast'); send('toast', { message: msg || 'Loading...', type: 'loading' }); },
    hideLoading: () => { requirePermission('ui:toast'); return request('ui.hideLoading'); }
  },
  meta: {
    id: initData.pluginId,
    version: initData.pluginVersion,
    name: initData.pluginName,
    author: initData.pluginAuthor,
    hostVersion: '2.0.0'
  },
  storage: hasPermission('storage:local') ? {
    get: (key) => request('storage.get', key),
    set: (key, value) => request('storage.set', key, value),
    remove: (key) => request('storage.remove', key),
    clear: () => request('storage.clear')
  } : undefined,
  on: (event, callback) => {
    if (!eventListeners.has(event)) eventListeners.set(event, new Set());
    eventListeners.get(event).add(callback);
    return () => { eventListeners.get(event)?.delete(callback); };
  }
};

// Notify host we're ready
send('ready', { pluginId: initData.pluginId });
`;
  }

  private waitForReady(instanceId: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const frame = this.plugins.get(instanceId);
      if (!frame) {
        reject(new Error('Plugin not found'));
        return;
      }

      const timeout = setTimeout(() => {
        // Clean up resolvers before rejecting
        frame.readyResolver = undefined;
        frame.readyRejecter = undefined;
        this.updateState(instanceId, 'error', 'Initialization timeout');
        reject(new Error('Plugin initialization timeout'));
      }, 10000);

      // Store resolvers for event-based resolution from handlePluginMessage
      frame.readyResolver = () => {
        clearTimeout(timeout);
        frame.readyResolver = undefined;
        frame.readyRejecter = undefined;
        resolve();
      };

      frame.readyRejecter = (error: Error) => {
        clearTimeout(timeout);
        frame.readyResolver = undefined;
        frame.readyRejecter = undefined;
        reject(error);
      };
    });
  }

  // ---------------------------------------------------------------------------
  // Private: Message Handling
  // ---------------------------------------------------------------------------

  private handlePluginMessage(instanceId: string, message: PluginMessage): void {
    const frame = this.plugins.get(instanceId);
    if (!frame) {
      return;
    }

    frame.instance.lastActivityAt = Date.now();

    switch (message.type) {
      case 'ready':
        this.updateState(instanceId, 'ready');
        // Resolve the waitForReady promise (event-based, not polling)
        frame.readyResolver?.();
        break;

      case 'error':
        this.updateState(instanceId, 'error', String(message.payload));
        // Reject the waitForReady promise (event-based, not polling)
        frame.readyRejecter?.(new Error(String(message.payload)));
        break;

      case 'request':
        this.handlePluginRequest(instanceId, message as PluginRequest);
        break;

      case 'toast':
        this.handleToast(message.payload as { message: string; type: string });
        break;

      case 'log':
        console.log(`[Plugin ${frame.instance.manifest.name}]`, message.payload);
        break;
    }
  }

  private async handlePluginRequest(instanceId: string, request: PluginRequest): Promise<void> {
    const frame = this.plugins.get(instanceId);
    if (!frame) {
      return;
    }

    const { method, args } = request.payload;
    let result: unknown;
    let success = true;
    let error: string | undefined;

    try {
      result = await this.executeMethod(instanceId, method, args);
    } catch (err) {
      success = false;
      error = err instanceof Error ? err.message : String(err);
    }

    // Send response
    const response: PluginResponse = {
      type: 'response',
      id: this.generateMessageId(),
      payload: {
        requestId: request.id,
        success,
        result,
        error,
      },
    };

    this.sendToPlugin(instanceId, response);
  }

  private async executeMethod(instanceId: string, method: string, args: unknown[]): Promise<unknown> {
    const frame = this.plugins.get(instanceId);
    if (!frame) {
      throw new Error('Plugin not found');
    }

    const manifest = frame.instance.manifest;

    // Check permissions
    this.checkPermission(manifest, method);

    // Route to handler
    switch (method) {
      case 'data.query':
        return this.handleDataQuery(args[0] as FeedId, args[1] as QueryOptions);

      case 'data.listFeeds':
        return this.handleListFeeds();

      case 'data.getFeed':
        return this.handleGetFeed(args[0] as FeedId);

      case 'data.subscribe':
        return this.handleDataSubscribe(instanceId, args[0] as FeedId);

      case 'render.getViewport':
        return this.viewport;

      case 'render.setViewport':
        this.viewport = args[0] as Viewport;
        return null;

      case 'ui.prompt':
        return this.handlePrompt(args[0] as PromptOptions);

      case 'ui.modal':
        // Reject modal content - modal rendering must be handled by the host UI
        // Plugin-supplied HTML is not rendered to prevent XSS
        return { id: args[0], status: 'rejected', reason: 'Modal rendering not supported' };

      case 'ui.modal.close':
        return null;

      case 'ui.hideLoading':
        return null;

      case 'storage.get':
        return this.handleStorageGet(manifest.id, args[0] as string);

      case 'storage.set':
        return this.handleStorageSet(manifest.id, args[0] as string, args[1]);

      case 'storage.remove':
        return this.handleStorageRemove(manifest.id, args[0] as string);

      case 'storage.clear':
        return this.handleStorageClear(manifest.id);

      default:
        throw new Error(`Unknown method: ${method}`);
    }
  }

  private checkPermission(manifest: PluginManifest, method: string): void {
    const permissionMap: Record<string, PluginPermission> = {
      'data.query': 'data:read',
      'data.listFeeds': 'data:read',
      'data.getFeed': 'data:read',
      'data.subscribe': 'data:read',
      'render.getViewport': 'render:canvas',
      'render.setViewport': 'render:canvas',
      'ui.prompt': 'ui:prompt',
      'ui.modal': 'ui:modal',
      'storage.get': 'storage:local',
      'storage.set': 'storage:local',
      'storage.remove': 'storage:local',
      'storage.clear': 'storage:local',
    };

    const required = permissionMap[method];
    if (required && !manifest.permissions.includes(required)) {
      throw new Error(`Permission denied: ${required}`);
    }
  }

  // ---------------------------------------------------------------------------
  // Private: Method Handlers
  // ---------------------------------------------------------------------------

  private async handleDataQuery(feedId: FeedId, options?: QueryOptions): Promise<DataFrame> {
    // Validate feed exists in catalog
    await this.catalog.init();
    const feed = await this.catalog.getFeed(feedId);
    if (!feed) {
      throw new Error(`Feed not found: ${feedId}`);
    }

    if (this.database) {
      const queryResult = await this.database.querySeries(feedId, {
        start: options?.start,
        end: options?.end,
        limit: options?.limit,
      });
      const timestamps = queryResult.timestamps;
      const values = queryResult.values;

      return {
        columns: ['timestamp', 'value'],
        types: ['timestamp', 'float64'],
        rowCount: timestamps.length,
        data: {
          timestamp: timestamps,
          value: values,
        },
        getFloat64: (col) => {
          if (col === 'timestamp') return timestamps;
          if (col === 'value') return values;
          return null;
        },
        getStrings: () => null,
      };
    }

    // Fallback: deterministic synthetic data if DB not attached
    const startTime = options?.start ?? feed.coverage.start;
    const endTime = options?.end ?? feed.coverage.end;
    const limit = Math.min(options?.limit ?? 1000, 10000);
    const frequencyMs = this.frequencyToMs(feed.coverage.frequency);
    const totalMs = (endTime as number) - (startTime as number);
    const rowCount = Math.min(Math.floor(totalMs / frequencyMs) + 1, limit);
    const timestamps = new Float64Array(rowCount);
    const values = new Float64Array(rowCount);
    const startTs = startTime as number;
    const seed = this.hashString(feedId);
    let rng = seed;

    for (let i = 0; i < rowCount; i++) {
      timestamps[i] = startTs + i * frequencyMs;
      rng = (rng * 1103515245 + 12345) & 0x7fffffff;
      const noise = (rng / 0x7fffffff - 0.5) * 10;
      values[i] = 100 + Math.sin(i / 20) * 20 + noise;
    }

    return {
      columns: ['timestamp', 'value'],
      types: ['timestamp', 'float64'],
      rowCount,
      data: {
        timestamp: timestamps,
        value: values,
      },
      getFloat64: (col) => (col === 'value' ? values : col === 'timestamp' ? timestamps : null),
      getStrings: () => null,
    };
  }

  private frequencyToMs(frequency: string): number {
    switch (frequency) {
      case '1m': return 60 * 1000;
      case '5m': return 5 * 60 * 1000;
      case '15m': return 15 * 60 * 1000;
      case '1h': return 60 * 60 * 1000;
      case '4h': return 4 * 60 * 60 * 1000;
      case '1d': return 24 * 60 * 60 * 1000;
      case '1w': return 7 * 24 * 60 * 60 * 1000;
      default: return 24 * 60 * 60 * 1000; // Default to daily
    }
  }

  private hashString(str: string): number {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      const char = str.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash; // Convert to 32-bit integer
    }
    return Math.abs(hash);
  }

  private async handleListFeeds(): Promise<FeedMetadata[]> {
    await this.catalog.init();
    const result = await this.catalog.search({ limit: 100 });
    return result.feeds;
  }

  private async handleGetFeed(feedId: FeedId): Promise<FeedMetadata | null> {
    await this.catalog.init();
    return this.catalog.getFeed(feedId);
  }

  private handleDataSubscribe(instanceId: string, feedId: FeedId): boolean {
    const frame = this.plugins.get(instanceId);
    if (!frame) {
      return false;
    }

    // Already subscribed to this feed
    if (frame.dataSubscriptions.has(feedId)) {
      return true;
    }

    // Create unsubscribe function for cleanup
    const unsubscribe = () => {
      frame.dataSubscriptions.delete(feedId);
    };

    // Track the subscription
    frame.dataSubscriptions.set(feedId, unsubscribe);

    return true;
  }

  private async handlePrompt(options: PromptOptions): Promise<string | null> {
    if (this.callbacks.onPrompt) {
      return this.callbacks.onPrompt(options);
    }
    return window.prompt(options.message ?? options.title, options.defaultValue ?? '');
  }

  private handleToast(payload: { message: string; type: string }): void {
    if (this.callbacks.onToast) {
      this.callbacks.onToast(payload.message, payload.type);
    } else {
      console.log(`[Toast:${payload.type}] ${payload.message}`);
    }
  }

  private handleStorageGet(pluginId: PluginId, key: string): unknown {
    const storageKey = `d4da-plugin-${pluginId}-${key}`;
    const value = localStorage.getItem(storageKey);
    return value ? JSON.parse(value) : null;
  }

  private handleStorageSet(pluginId: PluginId, key: string, value: unknown): void {
    const storageKey = `d4da-plugin-${pluginId}-${key}`;
    localStorage.setItem(storageKey, JSON.stringify(value));
  }

  private handleStorageRemove(pluginId: PluginId, key: string): void {
    const storageKey = `d4da-plugin-${pluginId}-${key}`;
    localStorage.removeItem(storageKey);
  }

  private handleStorageClear(pluginId: PluginId): void {
    const prefix = `d4da-plugin-${pluginId}-`;
    const keys = Object.keys(localStorage).filter((k) => k.startsWith(prefix));
    keys.forEach((k) => localStorage.removeItem(k));
  }

  // ---------------------------------------------------------------------------
  // Private: Utilities
  // ---------------------------------------------------------------------------

  private sendToPlugin(instanceId: string, message: PluginMessage): void {
    const frame = this.plugins.get(instanceId);
    if (!frame || !frame.iframe.contentWindow) {
      return;
    }

    // SECURITY: Always specify explicit origin, never use '*'
    // Since sandbox doesn't have allow-same-origin, iframe has opaque origin
    // We use '*' only because we can't know the opaque origin, but we verify
    // message source in handlePluginMessage
    try {
      frame.iframe.contentWindow.postMessage(message, '*');
    } catch (err) {
      console.error('[PluginHost] Failed to send message to plugin:', err);
    }
  }

  private updateState(instanceId: string, state: PluginState, error?: string): void {
    const frame = this.plugins.get(instanceId);
    if (!frame) {
      return;
    }

    frame.instance.state = state;
    frame.instance.error = error;

    this.callbacks.onPluginStateChange?.(frame.instance);
  }

  private validateManifest(manifest: PluginManifest): void {
    // Required fields
    if (!manifest.id || !manifest.name || !manifest.version) {
      throw new Error('Invalid manifest: missing required fields (id, name, version)');
    }

    // ID format: lowercase alphanumeric with hyphens, must start and end with alphanumeric
    if (!/^[a-z0-9][a-z0-9-]*[a-z0-9]$/.test(manifest.id) && !/^[a-z0-9]$/.test(manifest.id)) {
      throw new Error('Invalid plugin ID format: must be lowercase alphanumeric with hyphens');
    }

    // Version format: strict semver
    if (!/^\d+\.\d+\.\d+(-[a-z0-9.]+)?$/.test(manifest.version)) {
      throw new Error('Invalid version format: must be semver (e.g., 1.0.0)');
    }

    // Name length
    if (manifest.name.length < 1 || manifest.name.length > 100) {
      throw new Error('Plugin name must be 1-100 characters');
    }

    // Entry point validation (no path traversal)
    if (manifest.entry) {
      if (manifest.entry.includes('..') || manifest.entry.startsWith('/') || manifest.entry.startsWith('\\')) {
        throw new Error('Invalid entry point: path traversal not allowed');
      }
    }

    // Permissions validation
    if (manifest.permissions) {
      if (!Array.isArray(manifest.permissions)) {
        throw new Error('Permissions must be an array');
      }
      for (const perm of manifest.permissions) {
        if (!VALID_PERMISSIONS.includes(perm as PluginPermission)) {
          throw new Error(`Invalid permission: ${perm}`);
        }
      }
    }

    // URL validations (icons, previews)
    if (manifest.icon) {
      if (!this.isValidUrl(manifest.icon)) {
        throw new Error('Invalid icon URL: must be https');
      }
    }
    if (manifest.previews) {
      for (const url of manifest.previews) {
        if (!this.isValidUrl(url)) {
          throw new Error('Invalid preview URL: must be https');
        }
      }
    }
  }

  private isValidUrl(url: string): boolean {
    try {
      const parsed = new URL(url);
      // Only allow https for external resources, or data URIs for embedded
      return parsed.protocol === 'https:' || parsed.protocol === 'data:';
    } catch {
      return false;
    }
  }

  private generateInstanceId(): string {
    return `inst-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
  }

  private generateMessageId(): string {
    return `msg-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
  }
}

// =============================================================================
// Singleton Export
// =============================================================================

/** Shared plugin host instance */
export const pluginHost = new PluginHost();
