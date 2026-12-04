/**
 * Shared formatting and badge helpers for Release Workbench view modules.
 */

import type { StoredCallRecord, VintageSnapshot } from '../types';

export function formatSignedBcf(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return rounded > 0 ? `+${rounded}` : `${rounded}`;
}

export function proofBadgeMeta(call: StoredCallRecord | null): {
  label: string;
  className: string;
} {
  if (!call) {
    return {
      label: 'NO ACTIVE CALL',
      className: 'd4-badge d4-badge--neutral',
    };
  }
  if (call.proofTier === 'server-receipt' && call.verified) {
    return {
      label: 'SERVER RECEIPT · PRE-RELEASE',
      className: 'd4-badge d4-badge--success',
    };
  }
  if (call.proofTier === 'local-note') {
    return {
      label: 'LOCAL NOTE · PERSONAL',
      className: 'd4-badge d4-badge--warning',
    };
  }
  return {
    label: 'SPECIMEN CALL · EXAMPLE',
    className: 'd4-badge d4-badge--neutral',
  };
}

export function originBadgeMeta(vintage: VintageSnapshot): {
  label: string;
  className: string;
} {
  if (vintage.origin === 'live-capture') {
    return { label: 'LIVE EIA CAPTURE', className: 'd4-badge d4-badge--success' };
  }
  if (vintage.origin === 'imported-archive') {
    return { label: 'ARCHIVED IMPORT', className: 'd4-badge d4-badge--cyan' };
  }
  return { label: 'SPECIMEN VINTAGE', className: 'd4-badge d4-badge--neutral' };
}
