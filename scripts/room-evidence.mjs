import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

export const sha256 = bytes => 'sha256:' + createHash('sha256').update(bytes).digest('hex');
export async function inventory(directory, prefix = '') {
  const files = [];
  for (const name of (await fs.readdir(directory)).sort()) {
    const absolute = path.join(directory, name), relative = prefix ? prefix + '/' + name : name;
    const stat = await fs.lstat(absolute);
    if (stat.isSymbolicLink()) throw new Error('Evidence input must be a regular file or directory: ' + relative);
    if (stat.isDirectory()) files.push(...await inventory(absolute, relative));
    else { const bytes = await fs.readFile(absolute); files.push({ path: relative, sizeBytes: bytes.length, hash: sha256(bytes) }); }
  }
  return files;
}
export async function sourceEvidence(root) {
  const files = [];
  for (const name of ['src', 'apps', 'scripts', 'server', 'vendor', 'public', 'tests']) files.push(...await inventory(path.join(root, name), name));
  for (const name of ['package.json', 'package-lock.json', 'tsconfig.json', 'vite.config.mts', 'vitest.config.mts', 'playwright.config.ts', 'eslint.config.js', 'firebase.json', '.firebaserc']) {
    const bytes = await fs.readFile(path.join(root, name)); files.push({ path: name, sizeBytes: bytes.length, hash: sha256(bytes) });
  }
  files.sort((a, b) => a.path.localeCompare(b.path));
  return { commit: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
    sourceHash: sha256(Buffer.from(JSON.stringify(files))), files, node: process.version, platform: process.platform, architecture: process.arch };
}
