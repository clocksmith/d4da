/**
 * Plugin SDK Implementation
 *
 * This module provides the SDK that gets injected into plugin iframes.
 * It handles communication with the host via postMessage.
 */

import type {
  PluginSDK,
  PluginId,
  PluginVersion,
  DataFrame,
  DataRow,
  QueryOptions,
  Viewport,
  FrameCallback,
  FrameHandle,
  ToastType,
  PromptOptions,
  ModalHandle,
  PluginEvent,
  PluginMessage,
  PluginRequest,
  PluginResponse,
  Unsubscribe,
} from './types';
import type { FeedId, FeedMetadata } from '../catalog/types';

// =============================================================================
// Constants
// =============================================================================

const HOST_VERSION = '2.0.0';
const REQUEST_TIMEOUT = 30000; // 30 seconds

// =============================================================================
// Message Utilities
// =============================================================================

function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
}

// =============================================================================
// SDK Bridge Class
// =============================================================================

/**
 * Bridge for communication between plugin and host.
 * Handles request/response correlation and event subscriptions.
 */
class SDKBridge {
  private pendingRequests: Map<string, {
    resolve: (value: unknown) => void;
    reject: (error: Error) => void;
    timeout: ReturnType<typeof setTimeout>;
  }> = new Map();

  private eventListeners: Map<PluginEvent, Set<(data: unknown) => void>> = new Map();
  private hostOrigin: string;
  private pluginId: PluginId;

  constructor(pluginId: PluginId, hostOrigin: string) {
    this.pluginId = pluginId;
    this.hostOrigin = hostOrigin;
    this.setupMessageListener();
  }

  private setupMessageListener(): void {
    window.addEventListener('message', (event) => {
      // Verify origin
      if (event.origin !== this.hostOrigin) {
        return;
      }

      const message = event.data as PluginMessage;
      if (!message || !message.type) {
        return;
      }

      this.handleMessage(message);
    });
  }

  private handleMessage(message: PluginMessage): void {
    switch (message.type) {
      case 'response':
        this.handleResponse(message as PluginResponse);
        break;
      case 'viewport-change':
        this.emitEvent('viewport:change', message.payload);
        break;
      case 'data-update':
        this.emitEvent('data:update', message.payload);
        break;
      case 'destroy':
        this.emitEvent('blur', null);
        break;
      case 'suspend':
        this.emitEvent('blur', null);
        break;
      case 'resume':
        this.emitEvent('focus', null);
        break;
      default:
        console.warn(`[Plugin SDK] Unknown message type: ${message.type}`);
    }
  }

  private handleResponse(response: PluginResponse): void {
    const requestId = response.payload.requestId;
    const pending = this.pendingRequests.get(requestId);

    if (!pending) {
      console.warn(`[Plugin SDK] No pending request for ID: ${requestId}`);
      return;
    }

    clearTimeout(pending.timeout);
    this.pendingRequests.delete(requestId);

    if (response.payload.success) {
      pending.resolve(response.payload.result);
    } else {
      pending.reject(new Error(response.payload.error ?? 'Unknown error'));
    }
  }

  private emitEvent(event: PluginEvent, data: unknown): void {
    const listeners = this.eventListeners.get(event);
    if (listeners) {
      listeners.forEach((callback) => {
        try {
          callback(data);
        } catch (err) {
          console.error(`[Plugin SDK] Event handler error:`, err);
        }
      });
    }
  }

  /**
   * Send a request to the host and wait for response.
   */
  async request<T>(method: string, ...args: unknown[]): Promise<T> {
    return new Promise((resolve, reject) => {
      const requestId = generateId();

      const timeout = setTimeout(() => {
        this.pendingRequests.delete(requestId);
        reject(new Error(`Request timeout: ${method}`));
      }, REQUEST_TIMEOUT);

      this.pendingRequests.set(requestId, {
        resolve: resolve as (value: unknown) => void,
        reject,
        timeout,
      });

      const request: PluginRequest = {
        type: 'request',
        id: requestId,
        payload: {
          method,
          args,
        },
      };

      window.parent.postMessage(request, this.hostOrigin);
    });
  }

  /**
   * Send a one-way message to the host (no response expected).
   */
  send(type: 'toast' | 'log' | 'ready' | 'error', payload: unknown): void {
    const message: PluginMessage = {
      type,
      id: generateId(),
      payload,
    };
    window.parent.postMessage(message, this.hostOrigin);
  }

  /**
   * Subscribe to an event.
   */
  on(event: PluginEvent, callback: (data: unknown) => void): Unsubscribe {
    if (!this.eventListeners.has(event)) {
      this.eventListeners.set(event, new Set());
    }
    this.eventListeners.get(event)!.add(callback);

    return () => {
      this.eventListeners.get(event)?.delete(callback);
    };
  }

  /**
   * Clean up resources.
   */
  destroy(): void {
    // Clear all pending requests
    for (const [, pending] of this.pendingRequests) {
      clearTimeout(pending.timeout);
      pending.reject(new Error('SDK destroyed'));
    }
    this.pendingRequests.clear();
    this.eventListeners.clear();
  }
}

// =============================================================================
// SDK Factory
// =============================================================================

/**
 * Create the Plugin SDK for a plugin instance.
 */
export function createPluginSDK(params: {
  pluginId: PluginId;
  pluginName: string;
  pluginVersion: PluginVersion;
  pluginAuthor: string;
  hostOrigin: string;
  canvas: HTMLCanvasElement;
  permissions: string[];
}): PluginSDK {
  const bridge = new SDKBridge(params.pluginId, params.hostOrigin);
  const canvas = params.canvas;

  // Animation frame management
  let frameId: number | null = null;
  let lastFrameTime = 0;

  // Check permission helper
  const hasPermission = (perm: string): boolean => {
    return params.permissions.includes(perm);
  };

  const requirePermission = (perm: string): void => {
    if (!hasPermission(perm)) {
      throw new Error(`Permission denied: ${perm}`);
    }
  };

  // Build SDK object
  const sdk: PluginSDK = {
    // Data APIs
    data: {
      async query(feedId: FeedId, options?: QueryOptions): Promise<DataFrame> {
        requirePermission('data:read');
        return bridge.request<DataFrame>('data.query', feedId, options);
      },

      subscribe(feedId: FeedId, callback: (row: DataRow) => void): Unsubscribe {
        requirePermission('data:read');
        // Request subscription from host
        bridge.request('data.subscribe', feedId).catch((err) => {
          console.error('[Plugin SDK] Subscribe error:', err);
        });

        // Listen for data updates
        return bridge.on('data:update', (data) => {
          const update = data as { feedId: FeedId; row: DataRow };
          if (update.feedId === feedId) {
            callback(update.row);
          }
        });
      },

      async listFeeds(): Promise<FeedMetadata[]> {
        requirePermission('data:read');
        return bridge.request<FeedMetadata[]>('data.listFeeds');
      },

      async getFeed(feedId: FeedId): Promise<FeedMetadata | null> {
        requirePermission('data:read');
        return bridge.request<FeedMetadata | null>('data.getFeed', feedId);
      },
    },

    // Render APIs
    render: {
      getCanvas(): HTMLCanvasElement {
        requirePermission('render:canvas');
        return canvas;
      },

      getContext2D(): CanvasRenderingContext2D | null {
        requirePermission('render:canvas');
        return canvas.getContext('2d');
      },

      requestFrame(callback: FrameCallback): FrameHandle {
        requirePermission('render:canvas');

        const tick = (timestamp: number) => {
          const deltaTime = lastFrameTime ? timestamp - lastFrameTime : 0;
          lastFrameTime = timestamp;

          try {
            callback(timestamp, deltaTime);
          } catch (err) {
            console.error('[Plugin SDK] Frame callback error:', err);
          }

          frameId = requestAnimationFrame(tick);
        };

        frameId = requestAnimationFrame(tick);

        return {
          cancel: () => {
            if (frameId !== null) {
              cancelAnimationFrame(frameId);
              frameId = null;
            }
          },
        };
      },

      getViewport(): Viewport {
        requirePermission('render:canvas');
        // Synchronous - return cached viewport or request fresh
        return bridge.request<Viewport>('render.getViewport') as unknown as Viewport;
      },

      setViewport(viewport: Viewport): void {
        requirePermission('render:canvas');
        bridge.request('render.setViewport', viewport).catch((err) => {
          console.error('[Plugin SDK] setViewport error:', err);
        });
      },

      getDimensions(): { width: number; height: number } {
        requirePermission('render:canvas');
        return {
          width: canvas.width,
          height: canvas.height,
        };
      },

      setDimensions(width: number, height: number): void {
        requirePermission('render:canvas');
        canvas.width = width;
        canvas.height = height;
      },
    },

    // UI APIs
    ui: {
      toast(message: string, type: ToastType = 'info'): void {
        requirePermission('ui:toast');
        bridge.send('toast', { message, type });
      },

      async prompt(options: PromptOptions): Promise<string | null> {
        requirePermission('ui:prompt');
        return bridge.request<string | null>('ui.prompt', options);
      },

      modal(content: HTMLElement | string): ModalHandle {
        requirePermission('ui:modal');
        const modalId = generateId();

        // Send modal content to host
        const htmlContent = typeof content === 'string'
          ? content
          : content.outerHTML;

        bridge.request('ui.modal', { id: modalId, content: htmlContent }).catch((err) => {
          console.error('[Plugin SDK] Modal error:', err);
        });

        let onCloseCallback: (() => void) | null = null;

        // Listen for modal close
        const unsubscribe = bridge.on('modal:close' as PluginEvent, (data) => {
          if ((data as { id: string }).id === modalId) {
            onCloseCallback?.();
            unsubscribe();
          }
        });

        return {
          close: () => {
            bridge.request('ui.modal.close', modalId).catch(() => {});
            unsubscribe();
          },
          onClose: (callback: () => void) => {
            onCloseCallback = callback;
          },
        };
      },

      showLoading(message?: string): void {
        requirePermission('ui:toast');
        bridge.send('toast', { message: message ?? 'Loading...', type: 'loading' });
      },

      hideLoading(): void {
        requirePermission('ui:toast');
        bridge.request('ui.hideLoading').catch(() => {});
      },
    },

    // Metadata
    meta: {
      id: params.pluginId,
      version: params.pluginVersion,
      name: params.pluginName,
      author: params.pluginAuthor,
      hostVersion: HOST_VERSION,
    },

    // Storage (if permitted)
    storage: hasPermission('storage:local') ? {
      async get<T>(key: string): Promise<T | null> {
        return bridge.request<T | null>('storage.get', key);
      },

      async set<T>(key: string, value: T): Promise<void> {
        await bridge.request('storage.set', key, value);
      },

      async remove(key: string): Promise<void> {
        await bridge.request('storage.remove', key);
      },

      async clear(): Promise<void> {
        await bridge.request('storage.clear');
      },
    } : undefined,

    // Events
    on(event: PluginEvent, callback: (data: unknown) => void): Unsubscribe {
      return bridge.on(event, callback);
    },
  };

  // Notify host that SDK is ready
  bridge.send('ready', { pluginId: params.pluginId });

  return sdk;
}

// =============================================================================
// SDK Initialization (for plugin iframe)
// =============================================================================

/**
 * Initialize the SDK in a plugin iframe.
 * This is called automatically when the plugin loads.
 */
export function initializePluginSDK(): Promise<PluginSDK> {
  return new Promise((resolve, reject) => {
    // Wait for init message from host
    const initHandler = (event: MessageEvent) => {
      const message = event.data as PluginMessage;
      if (message?.type !== 'init') {
        return;
      }

      window.removeEventListener('message', initHandler);

      try {
        const payload = message.payload as {
          pluginId: string;
          pluginName: string;
          pluginVersion: string;
          pluginAuthor: string;
          hostOrigin: string;
          permissions: string[];
        };

        // Create canvas for plugin
        const canvas = document.createElement('canvas');
        canvas.id = 'plugin-canvas';
        canvas.style.width = '100%';
        canvas.style.height = '100%';
        document.body.appendChild(canvas);

        const sdk = createPluginSDK({
          pluginId: payload.pluginId as PluginId,
          pluginName: payload.pluginName,
          pluginVersion: payload.pluginVersion as PluginVersion,
          pluginAuthor: payload.pluginAuthor,
          hostOrigin: payload.hostOrigin,
          canvas,
          permissions: payload.permissions,
        });

        resolve(sdk);
      } catch (err) {
        reject(err);
      }
    };

    window.addEventListener('message', initHandler);

    // Timeout after 10 seconds
    setTimeout(() => {
      window.removeEventListener('message', initHandler);
      reject(new Error('SDK initialization timeout'));
    }, 10000);
  });
}

// =============================================================================
// Exports
// =============================================================================

export type { PluginSDK };
