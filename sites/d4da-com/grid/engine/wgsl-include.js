const INCLUDE_RE = /^\s*\/\/\s*#include\s+"([^"]+)"\s*$/gm;

export class WGSLPreprocessor {
  constructor({ basePath = './engine/shaders/' } = {}) {
    this.basePath = basePath.endsWith('/') ? basePath : basePath + '/';
    this.cache = new Map();
  }

  async fetch(path) {
    if (this.cache.has(path)) return this.cache.get(path);
    const url = this.basePath + path.replace(/^\.\//, '');
    const res = await fetch(url);
    if (!res.ok) throw new Error(`WGSL fetch failed: ${url} (${res.status})`);
    const text = await res.text();
    this.cache.set(path, text);
    return text;
  }

  async load(path, visited = new Set()) {
    if (visited.has(path)) return '';
    visited.add(path);
    const raw = await this.fetch(path);
    const out = [];
    let lastIndex = 0;
    INCLUDE_RE.lastIndex = 0;
    let m;
    while ((m = INCLUDE_RE.exec(raw)) !== null) {
      out.push(raw.slice(lastIndex, m.index));
      const inc = await this.load(m[1], visited);
      out.push(inc);
      lastIndex = INCLUDE_RE.lastIndex;
    }
    out.push(raw.slice(lastIndex));
    return out.join('');
  }

  inline(source, replacements = {}) {
    let out = source;
    for (const [k, v] of Object.entries(replacements)) {
      out = out.replaceAll(`#define:${k}`, String(v));
    }
    return out;
  }
}
