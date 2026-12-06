import { describe, expect, it } from 'vitest';
import { formatBytes } from '../format';

describe('formatBytes', () => {
  it('formats ordinary sizes', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(512)).toBe('512.0 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(5 * 1024 ** 3)).toBe('5.0 GB');
    expect(formatBytes(1536, 2)).toBe('1.50 KB');
  });

  it('never prints an undefined unit for a fractional axis tick', () => {
    // The volume chart pads an all-zero series to a maximum of 0.1.
    expect(formatBytes(0.1)).toBe('0.1 B');
    expect(formatBytes(0.075)).toBe('0.1 B');
  });

  it('never prints an undefined unit above the largest unit', () => {
    expect(formatBytes(1024 ** 4)).toBe('1.0 TB');
    expect(formatBytes(3 * 1024 ** 5)).toBe('3072.0 TB');
  });

  it('treats negative and non-finite input as empty', () => {
    expect(formatBytes(-5)).toBe('0 B');
    expect(formatBytes(Number.NaN)).toBe('0 B');
  });
});
