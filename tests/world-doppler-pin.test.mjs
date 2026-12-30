import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  assertPinnedDopplerSource,
  readDopplerPin,
} from '../scripts/sync-world-doppler.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('assertPinnedDopplerSource accepts exact pinned commit, version, and inventory digest and fails closed on drift', () => {
  const pin = readDopplerPin(repoRoot);
  assert.doesNotThrow(() => assertPinnedDopplerSource({
    sourceCommit: pin.runtime.sourceCommit,
    sourceVersion: pin.runtime.version,
    sourceInventorySha256: pin.runtime.inventorySha256,
    pin,
  }));

  // Negative control: newer unqualified commit carrying the exact same version 0.3.0 must fail closed.
  assert.throws(() => assertPinnedDopplerSource({
    sourceCommit: 'a20e8ad8e0000000000000000000000000000000',
    sourceVersion: pin.runtime.version,
    sourceInventorySha256: pin.runtime.inventorySha256,
    pin,
  }), /Refusing to sync unpinned Doppler source commit/);

  // Negative control: unexpected version mismatch must fail closed.
  assert.throws(() => assertPinnedDopplerSource({
    sourceCommit: pin.runtime.sourceCommit,
    sourceVersion: '0.3.1',
    sourceInventorySha256: pin.runtime.inventorySha256,
    pin,
  }), /Refusing to sync Doppler version/);

  // Negative control: unexpected working-tree/inventory byte mismatch must fail closed.
  assert.throws(() => assertPinnedDopplerSource({
    sourceCommit: pin.runtime.sourceCommit,
    sourceVersion: pin.runtime.version,
    sourceInventorySha256: '0'.repeat(64),
    pin,
  }), /Refusing to sync Doppler bytes with inventorySha256/);

  // Split demo/runtime pins: default full sync must fail closed even at runtime.sourceCommit,
  // naming both pinned demoSourceCommit and runtime.sourceCommit.
  const splitPin = {
    ...pin,
    demoSourceCommit: 'd6d83e9800000000000000000000000000000000',
  };
  assert.throws(() => assertPinnedDopplerSource({
    sourceCommit: splitPin.runtime.sourceCommit,
    sourceVersion: splitPin.runtime.version,
    sourceInventorySha256: splitPin.runtime.inventorySha256,
    pin: splitPin,
  }), new RegExp(`demoSourceCommit \\(${splitPin.demoSourceCommit}\\).*runtime\\.sourceCommit \\(${splitPin.runtime.sourceCommit}\\)`));

  // --demo-only at matching demoSourceCommit must still refuse if retained runtime does not match pin.runtime.
  assert.throws(() => assertPinnedDopplerSource({
    sourceCommit: splitPin.demoSourceCommit,
    retainedRuntime: { ...splitPin.runtime, inventorySha256: '1'.repeat(64) },
    demoOnly: true,
    pin: splitPin,
  }), /retained runtime.*does not match pinned runtime/);

  // --demo-only succeeds only when both demoSourceCommit AND retainedRuntime match the pins.
  assert.doesNotThrow(() => assertPinnedDopplerSource({
    sourceCommit: splitPin.demoSourceCommit,
    retainedRuntime: splitPin.runtime,
    demoOnly: true,
    pin: splitPin,
  }));
});

test('split demo promotion -> default sync refusal -> check sequence fails closed on default sync and mismatched runtime', (t) => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'd4da-split-pin-'));
  t.after(() => fs.rmSync(work, { recursive: true, force: true }));
  const d4daCopy = path.join(work, 'd4da');
  const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], {
    env: { ...process.env, GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 't@example.com' },
    encoding: 'utf8',
  });
  execFileSync('git', ['clone', '--quiet', repoRoot, d4daCopy]);
  // Copy the updated scripts into the disposable clone so we test the exact candidate tree.
  fs.copyFileSync(path.join(repoRoot, 'scripts/sync-world-doppler.mjs'), path.join(d4daCopy, 'scripts/sync-world-doppler.mjs'));
  fs.copyFileSync(path.join(repoRoot, 'scripts/check-world-doppler.mjs'), path.join(d4daCopy, 'scripts/check-world-doppler.mjs'));
  fs.mkdirSync(path.join(d4daCopy, 'scripts/hosting-pins'), { recursive: true });
  fs.copyFileSync(path.join(repoRoot, 'scripts/hosting-pins/doppler.json'), path.join(d4daCopy, 'scripts/hosting-pins/doppler.json'));

  // Create a synthetic split pin (demo promoted to a newer commit while runtime remains pinned to 3ca52ed2).
  const pinPath = path.join(d4daCopy, 'scripts/hosting-pins/doppler.json');
  const pin = JSON.parse(fs.readFileSync(pinPath, 'utf8'));
  const fakeDemoCommit = 'd6d83e9811111111111111111111111111111111';
  const splitPin = { ...pin, demoSourceCommit: fakeDemoCommit };
  fs.writeFileSync(pinPath, JSON.stringify(splitPin, null, 2) + '\n');

  // Create a minimal Doppler repo whose HEAD matches runtime.sourceCommit (simulating default sync at old runtime commit).
  const fakeDoppler = path.join(work, 'doppler');
  fs.mkdirSync(fakeDoppler);
  git(fakeDoppler, 'init', '-q');
  for (const rel of ['demo/index.html', 'src/version.js', 'tests/kernels/k.js', 'tests/fixtures/linear-core-activation-accuracy.json',
    'tests/fixtures/linear-core-refined-accuracy.json', 'tests/fixtures/q4k-ordered-accumulation.json',
    'tests/fixtures/rmsnorm-inverse-root.json', 'benchmarks/vendors/v.json', 'models/catalog.json', 'LICENSE', 'NOTICE']) {
    const abs = path.join(fakeDoppler, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, rel === 'src/version.js' ? "export const DOPPLER_VERSION = '0.3.0';\n" : '{}');
  }
  git(fakeDoppler, 'add', '.');
  git(fakeDoppler, 'commit', '-q', '-m', 'demo commit');

  const releaseBefore = fs.readFileSync(path.join(d4daCopy, 'sites/d4da-com/doppler/release.json'), 'utf8');
  const res = spawnSync(process.execPath, ['scripts/sync-world-doppler.mjs'], {
    cwd: d4daCopy,
    env: { ...process.env, DOPPLER_WORLD_SOURCE: fakeDoppler },
    encoding: 'utf8',
  });
  assert.notEqual(res.status, 0);
  assert.match(res.stderr + res.stdout, new RegExp(fakeDemoCommit));
  assert.match(res.stderr + res.stdout, new RegExp(pin.runtime.sourceCommit));
  assert.equal(fs.readFileSync(path.join(d4daCopy, 'sites/d4da-com/doppler/release.json'), 'utf8'), releaseBefore);
});

test('sync-world-doppler.mjs CLI fails closed on an unpinned git HEAD without modifying sites/d4da-com/doppler', (t) => {
  const fakeDoppler = fs.mkdtempSync(path.join(os.tmpdir(), 'd4da-unpinned-doppler-'));
  t.after(() => fs.rmSync(fakeDoppler, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', ['-C', fakeDoppler, ...args], {
    env: { ...process.env, GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 't@example.com' },
  });
  git('init', '-q');
  for (const rel of ['demo/index.html', 'src/version.js', 'tests/kernels/k.js', 'tests/fixtures/linear-core-activation-accuracy.json',
    'tests/fixtures/linear-core-refined-accuracy.json', 'tests/fixtures/q4k-ordered-accumulation.json',
    'tests/fixtures/rmsnorm-inverse-root.json', 'benchmarks/vendors/v.json', 'models/catalog.json', 'LICENSE', 'NOTICE']) {
    const abs = path.join(fakeDoppler, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, rel === 'src/version.js' ? "export const DOPPLER_VERSION = '0.3.0';\n" : '{}');
  }
  git('add', '.');
  git('commit', '-q', '-m', 'unqualified main commit under same 0.3.0 version');

  const beforeRelease = fs.readFileSync(path.join(repoRoot, 'sites/d4da-com/doppler/release.json'), 'utf8');
  const res = spawnSync(process.execPath, ['scripts/sync-world-doppler.mjs'], {
    cwd: repoRoot,
    env: { ...process.env, DOPPLER_WORLD_SOURCE: fakeDoppler },
    encoding: 'utf8',
  });
  assert.notEqual(res.status, 0);
  assert.match(res.stderr + res.stdout, /Refusing to sync unpinned Doppler source commit/);
  assert.equal(fs.readFileSync(path.join(repoRoot, 'sites/d4da-com/doppler/release.json'), 'utf8'), beforeRelease);
});
