// Compare a checked Fawn hosting package with every file served by an origin.
import { readdir, readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import path from 'node:path';
const root = path.resolve('.fawn-hosting');
const origin = process.env.FAWN_VERIFY_ORIGIN;
assert.ok(origin && /^https?:\/\//.test(origin), 'Set FAWN_VERIFY_ORIGIN to the checked HTTP(S) origin');

async function files(directory = '') {
  const rows = [];
  for (const entry of await readdir(path.join(root, directory), { withFileTypes: true })) {
    const name = path.join(directory, entry.name);
    if (entry.isDirectory()) rows.push(...await files(name));
    else rows.push(name);
  }
  return rows;
}

const rows = await Promise.all((await files()).sort().map(async name => {
  const expected = await readFile(path.join(root, name));
  const response = await fetch(new URL(name, origin.replace(/\/$/, '') + '/'));
  assert.equal(response.status, 200, name);
  const actual = Buffer.from(await response.arrayBuffer());
  assert.ok(expected.equals(actual), `${name} must match packaged bytes`);
  return { path: name, bytes: actual.length, sha256: createHash('sha256').update(actual).digest('hex') };
}));

const receipt = {
  passed: true,
  checkedAt: new Date().toISOString(),
  origin,
  release: JSON.parse(await readFile(path.join(root, 'release.json'), 'utf8')),
  files: rows,
};
if (process.env.FAWN_VERIFY_OUTPUT) {
  await mkdir(path.dirname(path.resolve(process.env.FAWN_VERIFY_OUTPUT)), { recursive: true });
  await writeFile(process.env.FAWN_VERIFY_OUTPUT, JSON.stringify(receipt, null, 2) + '\n');
}
console.log(JSON.stringify({ passed: true, origin, files: rows.length, release: receipt.release }));
