/**
 * Example Plugins
 *
 * Reference implementations demonstrating Plugin SDK usage.
 */

export { manifest as lineChartManifest, plugin as lineChartPlugin, bundle as lineChartBundle } from './line-chart';
export { manifest as candlestickManifest, plugin as candlestickPlugin, bundle as candlestickBundle } from './candlestick';
export { manifest as heatmapManifest, plugin as heatmapPlugin, bundle as heatmapBundle } from './heatmap';

import { manifest as lineChartManifest, bundle as lineChartBundle } from './line-chart';
import { manifest as candlestickManifest, bundle as candlestickBundle } from './candlestick';
import { manifest as heatmapManifest, bundle as heatmapBundle } from './heatmap';
import type { InstalledPlugin } from '../types';

/**
 * Get all example plugins pre-packaged for installation.
 */
export function getExamplePlugins(): InstalledPlugin[] {
  return [
    {
      manifest: lineChartManifest,
      installedAt: Date.now(),
      updateAvailable: false,
      bundle: lineChartBundle,
    },
    {
      manifest: candlestickManifest,
      installedAt: Date.now(),
      updateAvailable: false,
      bundle: candlestickBundle,
    },
    {
      manifest: heatmapManifest,
      installedAt: Date.now(),
      updateAvailable: false,
      bundle: heatmapBundle,
    },
  ];
}
