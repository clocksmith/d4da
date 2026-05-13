#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const REQUIRED = ['id'];
const OPTIONAL = ['url', 'tags', 'kind', 'bbox', 'lods', 'materials', 'license', 'source', 'author', 'createdAt', 'hash'];

async function main() {
  const arg = process.argv[2];
  if (!arg) {
    console.error('usage: node scripts/validate-assets.mjs <manifest.json>');
    process.exit(2);
  }
  const path = resolve(arg);
  const text = await readFile(path, 'utf8');
  let manifest;
  try { manifest = JSON.parse(text); }
  catch (e) { console.error(`invalid JSON: ${e.message}`); process.exit(2); }
  if (!manifest || typeof manifest !== 'object' || !Array.isArray(manifest.assets)) {
    console.error('manifest must be an object with an "assets" array');
    process.exit(2);
  }
  const ids = new Set();
  let errors = 0;
  manifest.assets.forEach((a, i) => {
    if (!a || typeof a !== 'object') { console.error(`assets[${i}]: not an object`); errors++; return; }
    for (const k of REQUIRED) if (a[k] == null) { console.error(`assets[${i}]: missing required field "${k}"`); errors++; }
    if (a.id && ids.has(a.id)) { console.error(`assets[${i}]: duplicate id "${a.id}"`); errors++; }
    if (a.id) ids.add(a.id);
    if (a.bbox && (!Array.isArray(a.bbox) || a.bbox.length !== 6)) { console.error(`assets[${i}].bbox: must be [minX,minY,minZ,maxX,maxY,maxZ]`); errors++; }
    if (a.tags && !Array.isArray(a.tags)) { console.error(`assets[${i}].tags: must be an array`); errors++; }
    if (a.lods && !Array.isArray(a.lods)) { console.error(`assets[${i}].lods: must be an array`); errors++; }
    if (!a.url && !a.lods?.length && !a.build) { console.warn(`assets[${i}]: no url, lods, or build — entry will not load`); }
    for (const k of Object.keys(a)) {
      if (!REQUIRED.includes(k) && !OPTIONAL.includes(k) && k !== 'build') {
        console.warn(`assets[${i}]: unknown field "${k}"`);
      }
    }
  });
  if (errors) {
    console.error(`---\n${errors} error(s) in ${path}`);
    process.exit(1);
  }
  console.log(`ok: ${manifest.assets.length} asset(s) validated`);
}

main().catch((e) => { console.error(e); process.exit(2); });
