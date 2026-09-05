import { describe, expect, it } from 'vitest';
import { digestBytes, fromBase64, toBase64 } from '../signed-record';

describe('portable artifact encoding', () => {
  it('round trips model-sized bytes without a regexp stack overflow', async () => {
    const bytes = new Uint8Array(40 * 1024 * 1024 + 1);
    for (let i = 0; i < bytes.length; i++) bytes[i] = i % 251;
    const decoded = fromBase64(toBase64(bytes));
    expect(decoded.byteLength).toBe(bytes.byteLength);
    expect(await digestBytes(decoded)).toBe(await digestBytes(bytes));
  }, 30000);

  it('accepts canonical padding and rejects alternate or ambiguous encodings', () => {
    for (const value of ['', 'AA==', 'AAA=', 'AAAA', '/w==', '//8=']) {
      expect(toBase64(fromBase64(value))).toBe(value);
    }
    for (const value of ['A', 'AAA', '=AAA', 'A===', '====', 'AA=Z', 'AA==AAAA', 'AA\n=', 'AA-=', 'AB==', 'AAB=']) {
      expect(() => fromBase64(value), value).toThrow();
    }
  });
});
