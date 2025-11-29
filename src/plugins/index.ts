/**
 * D4DA Plugin System
 *
 * Enables community-built visualizations and tools.
 * Plugins run in sandboxed iframes with controlled permissions.
 */

// Types
export type {
  PluginId,
  PluginVersion,
  PluginPermission,
  PluginPricing,
  PluginManifest,
  DataFrame,
  DataRow,
  QueryOptions,
  Viewport,
  FrameCallback,
  FrameHandle,
  ToastType,
  PromptOptions,
  ModalHandle,
  PluginSDK,
  PluginEvent,
  PluginState,
  PluginInstance,
  PluginDefinition,
  MessageType,
  PluginMessage,
  PluginRequest,
  PluginResponse,
  PluginRegistryEntry,
  InstalledPlugin,
  Unsubscribe,
} from './types';

// Type constructors
export { pluginId, pluginVersion } from './types';

// SDK
export { createPluginSDK, initializePluginSDK } from './sdk';

// Host
export { PluginHost, pluginHost } from './host';
