/**
 * Dashboard number formatting shared by every panel.
 */

const BYTE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB'] as const;

/**
 * Formats a byte count with a binary unit.
 *
 * Chart axes pass fractional values (a padded maximum of 0.1 when nothing has
 * transferred) and long-lived nodes pass more than 1024 GB; both used to index
 * outside the unit list and print "undefined".
 */
export function formatBytes(bytes: number, digits = 1): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const exponent = Math.floor(Math.log(bytes) / Math.log(1024));
  const index = Math.min(Math.max(exponent, 0), BYTE_UNITS.length - 1);
  return `${(bytes / Math.pow(1024, index)).toFixed(digits)} ${BYTE_UNITS[index]}`;
}
