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

// =============================================================================
// Constants
// =============================================================================

const SANDBOX_ATTRIBUTES = [
  'allow-scripts',
  'allow-same-origin', // Required for postMessage
].join(' ');

const HOST_ORIGIN = typeof window !== 'undefined' ? window.location.origin : '';

// =============================================================================
// Types
// =============================================================================

interface PluginFrame {
  iframe: HTMLIFrameElement;
  instance: PluginInstance;
  messageHandler: (event: MessageEvent) => void;
  dataSubscriptions: Map<FeedId, Unsubscribe>;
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

  constructor(options: {
    catalog?: DataCatalog;
    callbacks?: HostCallbacks;
  } = {}) {
    this.catalog = options.catalog ?? catalog;
    this.callbacks = options.callbacks ?? {};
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
    const messageHandler = (event: MessageEvent) => {
      if (event.source !== iframe.contentWindow) {
        return;
      }
      this.handlePluginMessage(instanceId, event.data as PluginMessage);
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
    // Minimal SDK bootstrap code
    return `
// SDK Bootstrap
const initData = window.__D4DA_PLUGIN_INIT__;
const pendingRequests = new Map();
let isReady = false;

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

// Handle messages from host
window.addEventListener('message', (e) => {
  if (e.origin !== initData.hostOrigin) return;
  const msg = e.data;
  if (msg.type === 'response') {
    const pending = pendingRequests.get(msg.payload.requestId);
    if (pending) {
      pendingRequests.delete(msg.payload.requestId);
      if (msg.payload.success) pending.resolve(msg.payload.result);
      else pending.reject(new Error(msg.payload.error));
    }
  }
});

// Create canvas
const canvas = document.createElement('canvas');
canvas.id = 'plugin-canvas';
document.body.appendChild(canvas);

// Build SDK
window.d4da = {
  data: {
    query: (feedId, opts) => request('data.query', feedId, opts),
    listFeeds: () => request('data.listFeeds'),
    getFeed: (feedId) => request('data.getFeed', feedId),
    subscribe: () => { throw new Error('Not implemented in bootstrap'); }
  },
  render: {
    getCanvas: () => canvas,
    getContext2D: () => canvas.getContext('2d'),
    requestFrame: (cb) => {
      let id = null;
      let last = 0;
      const tick = (ts) => { cb(ts, ts - last); last = ts; id = requestAnimationFrame(tick); };
      id = requestAnimationFrame(tick);
      return { cancel: () => cancelAnimationFrame(id) };
    },
    getViewport: () => request('render.getViewport'),
    setViewport: (v) => request('render.setViewport', v),
    getDimensions: () => ({ width: canvas.width, height: canvas.height }),
    setDimensions: (w, h) => { canvas.width = w; canvas.height = h; }
  },
  ui: {
    toast: (msg, type) => send('toast', { message: msg, type: type || 'info' }),
    prompt: (opts) => request('ui.prompt', opts),
    modal: () => { throw new Error('Not implemented in bootstrap'); },
    showLoading: (msg) => send('toast', { message: msg || 'Loading...', type: 'loading' }),
    hideLoading: () => request('ui.hideLoading')
  },
  meta: {
    id: initData.pluginId,
    version: initData.pluginVersion,
    name: initData.pluginName,
    author: initData.pluginAuthor,
    hostVersion: '2.0.0'
  },
  on: () => () => {}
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
        this.updateState(instanceId, 'error', 'Initialization timeout');
        reject(new Error('Plugin initialization timeout'));
      }, 10000);

      // Wait for ready message (handled in handlePluginMessage)
      const checkReady = setInterval(() => {
        if (frame.instance.state === 'ready') {
          clearTimeout(timeout);
          clearInterval(checkReady);
          resolve();
        } else if (frame.instance.state === 'error') {
          clearTimeout(timeout);
          clearInterval(checkReady);
          reject(new Error(frame.instance.error ?? 'Plugin error'));
        }
      }, 50);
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
        break;

      case 'error':
        this.updateState(instanceId, 'error', String(message.payload));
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
    // In a real implementation, this would query the database
    // For now, return mock data
    const timestamps = new Float64Array(100);
    const values = new Float64Array(100);
    const now = Date.now();

    for (let i = 0; i < 100; i++) {
      timestamps[i] = now - (99 - i) * 86400000;
      values[i] = Math.sin(i / 10) * 50 + 50;
    }

    return {
      columns: ['timestamp', 'value'],
      types: ['timestamp', 'float64'],
      rowCount: 100,
      data: {
        timestamp: timestamps,
        value: values,
      },
      getFloat64: (col) => col === 'value' ? values : col === 'timestamp' ? timestamps : null,
      getStrings: () => null,
    };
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
    // In a real implementation, this would set up a subscription
    // For now, just acknowledge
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

    frame.iframe.contentWindow.postMessage(message, '*');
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
    if (!manifest.id || !manifest.name || !manifest.version) {
      throw new Error('Invalid manifest: missing required fields');
    }

    if (!/^[a-z0-9-]+$/.test(manifest.id)) {
      throw new Error('Invalid plugin ID format');
    }

    if (!/^\d+\.\d+\.\d+/.test(manifest.version)) {
      throw new Error('Invalid version format');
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
