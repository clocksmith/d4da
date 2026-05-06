// Minimal NumPy .npy reader for the byte layouts the splice receipt ships.
// Supports v1.0/v2.0 headers, little-endian f16 and f32, 1-D shapes only —
// which is all the chunked activation/weight/output tensors here use.

export const NPY_MAGIC = new Uint8Array([0x93, 0x4E, 0x55, 0x4D, 0x50, 0x59]); // \x93NUMPY

const DTYPE_TABLE = {
  '<f2': { ctor: Uint16Array, bytes: 2, label: 'float16' },
  '<f4': { ctor: Float32Array, bytes: 4, label: 'float32' },
};

function bytesEqual(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return false;
  return true;
}

function parseHeaderDict(text) {
  // Header is a Python dict literal. We expect three keys: 'descr',
  // 'fortran_order', 'shape'. The receipt-shipped files all use this
  // simple form, so a small regex scrape is enough.
  const out = {};
  const descr = text.match(/'descr'\s*:\s*'([^']+)'/);
  if (descr) out.descr = descr[1];
  const fortran = text.match(/'fortran_order'\s*:\s*(True|False)/);
  if (fortran) out.fortran_order = fortran[1] === 'True';
  const shape = text.match(/'shape'\s*:\s*\(([^)]*)\)/);
  if (shape) {
    out.shape = shape[1]
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length)
      .map((s) => parseInt(s, 10));
  }
  return out;
}

export async function loadNpy(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`fetch ${url}: ${res.status}`);
  const buf = new Uint8Array(await res.arrayBuffer());
  return parseNpy(buf);
}

export function parseNpy(buf) {
  if (buf.length < 10) throw new Error('npy: short buffer');
  const magic = buf.subarray(0, 6);
  if (!bytesEqual(magic, NPY_MAGIC)) throw new Error('npy: bad magic');
  const major = buf[6];
  const minor = buf[7];
  let headerLen;
  let headerStart;
  if (major === 1) {
    headerLen = buf[8] | (buf[9] << 8);
    headerStart = 10;
  } else if (major === 2 || major === 3) {
    const view = new DataView(buf.buffer, buf.byteOffset + 8, 4);
    headerLen = view.getUint32(0, true);
    headerStart = 12;
  } else {
    throw new Error(`npy: unsupported version ${major}.${minor}`);
  }
  const headerEnd = headerStart + headerLen;
  const headerText = new TextDecoder('utf-8').decode(buf.subarray(headerStart, headerEnd));
  const header = parseHeaderDict(headerText);
  const dtype = DTYPE_TABLE[header.descr];
  if (!dtype) throw new Error(`npy: unsupported dtype ${header.descr}`);
  if (header.fortran_order) throw new Error('npy: fortran_order=True not supported');
  const elemCount = (header.shape || [0]).reduce((a, b) => a * b, 1);
  const dataBytes = elemCount * dtype.bytes;
  if (buf.length - headerEnd < dataBytes) throw new Error('npy: truncated data segment');
  // Dtype views have alignment requirements — copy into a fresh ArrayBuffer
  // so we can mint typed arrays at offset 0 regardless of the npy header
  // length parity.
  const aligned = new ArrayBuffer(dataBytes);
  new Uint8Array(aligned).set(buf.subarray(headerEnd, headerEnd + dataBytes));
  const view = new dtype.ctor(aligned);
  return {
    descr: header.descr,
    dtype: dtype.label,
    shape: header.shape,
    elemCount,
    bytes: buf.subarray(headerEnd, headerEnd + dataBytes),
    view,
    raw: buf,
  };
}

// IEEE 754 half-to-float — mirrors what WebGPU does internally for f16
// loads. Used by the CPU fallback to keep math identical to the WebGPU
// path's f16 dequant step.
export function f16ToF32(h) {
  const sign = (h & 0x8000) >>> 15;
  const exp = (h & 0x7C00) >>> 10;
  const frac = h & 0x03FF;
  if (exp === 0) {
    if (frac === 0) return sign ? -0 : 0;
    // subnormal
    const m = frac / 1024;
    const v = m * Math.pow(2, -14);
    return sign ? -v : v;
  }
  if (exp === 0x1F) {
    if (frac === 0) return sign ? -Infinity : Infinity;
    return NaN;
  }
  const m = 1 + frac / 1024;
  const v = m * Math.pow(2, exp - 15);
  return sign ? -v : v;
}

// sha256 over a byte view, formatted to match the receipt's `sha256:<hex>`
// strings as well as the bare-hex form some fields use.
export async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
