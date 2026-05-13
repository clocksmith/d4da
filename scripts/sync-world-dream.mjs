// Mirrors the Dream browser runtime into d4da/sites/d4da-com/dream/
// so a D4DA world deploy can publish it at d4da.com/dream.
//
// This intentionally copies the runtime surface, not Dream's training corpus,
// benchmark history, local worktrees, or on-demand Doppler/HF embedding weights.
// Plasma is copied from its sibling repo and the Dream browser import is
// rewritten to the vendored module path.

import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..');
const dreamRoot = path.resolve(repoRoot, '../dream');
const plasmaRoot = path.resolve(process.env.DREAM_PLASMA_SOURCE || path.resolve(repoRoot, '../plasma'));
const worldRoot = path.resolve(repoRoot, 'sites/d4da-com');
const dreamTargetRoot = path.resolve(worldRoot, 'dream');
const plasmaTargetRoot = path.resolve(dreamTargetRoot, 'vendor/plasma');

const DREAM_PLASMA_IMPORT = 'from "@deco/plasma"';
const D4DA_DREAM_PLASMA_IMPORT = 'from "/dream/vendor/plasma/src/index.js"';
const DREAM_EMBED_LOCAL_RUNTIME_TEMPLATE = 'runtimeBaseUrlTemplate: "{origin}/doppler/models/local/{modelId}",';
const D4DA_EMBED_HF_RUNTIME_TEMPLATE =
  'runtimeBaseUrlTemplate: "https://huggingface.co/Clocksmith/rdrr/resolve/95f0b29ec73dea70394c6bcfa8407bc6796df6c9/models/{modelId}",';
const DREAM_MODEL_URL_PATH_DEFAULT = 'ui.modelUrl.value = new URL(DEFAULT_EMBED_MODEL_URL).pathname;';
const D4DA_MODEL_URL_HREF_DEFAULT = 'ui.modelUrl.value = new URL(DEFAULT_EMBED_MODEL_URL).href;';
const DREAM_TRAINING_MODE_SERVER_AVAILABLE = `function serverAvailable() {
  return typeof window !== "undefined"
    && typeof fetch === "function"
    && /^https?:$/i.test(String(window.location?.protocol || ""));
}`;
const D4DA_TRAINING_MODE_SERVER_UNAVAILABLE = `function serverAvailable() {
  return false;
}`;
const DREAM_PROVIDER_CONFIG_URL = 'const providerConfigUrl = new URL("../assets/provider-config.v0.json", import.meta.url).href;';
const D4DA_PROVIDER_CONFIG_URL =
  'const providerConfigUrl = new URL("../assets/provider-config.v0.json?d4da_world_sync=provider-config-v1", import.meta.url).href;';

const RUNTIME_DIRS = Object.freeze([
  'app',
  'core',
  'adapters',
  'vendor',
  'protocol',
  'schemas',
  'tools/index-builder',
]);

const ASSET_DIRS = Object.freeze([
  'auth-providers',
  'capabilities',
  'catalog',
  'catalog-index',
  'components',
  'compose-profiles',
  'concept-graph',
  'eval',
  'fixtures',
  'goldens',
  'intent-fidelity',
  'lora',
  'model-families',
  'model-lineage',
  'plasma',
  'policy',
  'policy-templates',
  'runtime',
  'situation',
  'task-frames',
  'taxonomy',
  'themes',
  'ui',
]);

const ASSET_FILES = Object.freeze([
  'provider-config.v0.json',
]);

const MODEL_DIRS = Object.freeze([
  'concept-graph-decomposer-v0',
  'd1-to2-bridge-diffusion-v0',
  'd1-to2-bridge-gpu-v1',
  'd1-to2-bridge-linear-v0',
  'ebrm-diffusion-v0',
  'ebrm-gpu-v1',
  'ebrm-linear-v0',
  'intent-controls-diffusion-v0',
  'intent-controls-diffusion-v0-neural',
  'intent-controls-linear-v0',
  'intent-controls-task-contract-projector-v1',
  'synthesis-mixer-diffusion-v0',
  'synthesis-mixer-gpu-v1',
  'synthesis-mixer-linear-v0',
  'ui-composer-diffusion-v0',
  'ui-composer-graph-webgpu-v1',
  'ui-ebrm-diffusion-v0',
  'ui-ebrm-diffusion-v1',
]);

const TRAINING_FILES = Object.freeze([
  'ui-composer/bootstrap-templates.v0.json',
  'energy/intent-posterior/eval/rollout-gates.v0.json',
  'energy/intent-posterior/eval/intent-projector-acceptance.summary.v0.json',
]);

const PLASMA_RUNTIME_DIRS = Object.freeze([
  'src',
  'contracts',
  'profiles',
]);

const PLASMA_RUNTIME_FILES = Object.freeze([
  'package.json',
]);

function ensureExists(targetPath) {
  if (!existsSync(targetPath)) {
    throw new Error(`Missing required source path: ${targetPath}`);
  }
}

function resetTarget(targetPath) {
  rmSync(targetPath, { force: true, recursive: true });
}

function ensureParent(targetPath) {
  mkdirSync(path.dirname(targetPath), { recursive: true });
}

function createFilter(sourceRoot) {
  return (sourcePath) => {
    const relativePath = path.relative(sourceRoot, sourcePath);
    if (!relativePath) return true;
    const segments = relativePath.split(path.sep);
    if (segments.some((segment) => segment.startsWith('.'))) return false;
    if (segments.includes('node_modules')) return false;
    return true;
  };
}

function syncDirectoryFrom(sourcePath, targetPath) {
  ensureExists(sourcePath);
  resetTarget(targetPath);
  ensureParent(targetPath);
  cpSync(sourcePath, targetPath, {
    recursive: true,
    dereference: true,
    filter: createFilter(sourcePath),
  });
  console.log(`synced ${path.relative(repoRoot, sourcePath)} -> ${path.relative(repoRoot, targetPath)}`);
}

function syncDirectory(sourceRelative, targetRelative = sourceRelative) {
  syncDirectoryFrom(path.resolve(dreamRoot, sourceRelative), path.resolve(dreamTargetRoot, targetRelative));
}

function syncFile(sourceRelative, targetRelative = sourceRelative) {
  const sourcePath = path.resolve(dreamRoot, sourceRelative);
  const targetPath = path.resolve(dreamTargetRoot, targetRelative);
  syncFileFrom(sourcePath, targetPath);
}

function syncFileFrom(sourcePath, targetPath) {
  ensureExists(sourcePath);
  resetTarget(targetPath);
  ensureParent(targetPath);
  cpSync(sourcePath, targetPath, { dereference: true });
  console.log(`synced ${path.relative(repoRoot, sourcePath)} -> ${path.relative(repoRoot, targetPath)}`);
}

function syncPlasmaRuntime() {
  ensureExists(plasmaRoot);
  resetTarget(plasmaTargetRoot);
  mkdirSync(plasmaTargetRoot, { recursive: true });

  for (const dir of PLASMA_RUNTIME_DIRS) {
    syncDirectoryFrom(path.resolve(plasmaRoot, dir), path.resolve(plasmaTargetRoot, dir));
  }

  for (const file of PLASMA_RUNTIME_FILES) {
    syncFileFrom(path.resolve(plasmaRoot, file), path.resolve(plasmaTargetRoot, file));
  }
}

function rewriteRequiredText(targetPath, from, to) {
  ensureExists(targetPath);
  const before = readFileSync(targetPath, 'utf8');
  if (!before.includes(from)) {
    throw new Error(`Expected text not found in ${path.relative(repoRoot, targetPath)}.`);
  }
  writeFileSync(targetPath, before.replaceAll(from, to));
  console.log(`rewrote ${path.relative(repoRoot, targetPath)}`);
}

function writeRedirectIndex() {
  const targetPath = path.join(dreamTargetRoot, 'index.html');
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="refresh" content="0; url=/dream/app/">
  <title>Dream | D4DA</title>
  <script>
    const target = new URL('/dream/app/', window.location.origin);
    target.search = window.location.search;
    target.hash = window.location.hash;
    window.location.replace(target.toString());
  </script>
</head>
<body>
  <p><a href="/dream/app/">Open Dream</a></p>
</body>
</html>
`;
  writeFileSync(targetPath, html);
  console.log(`wrote ${path.relative(repoRoot, targetPath)}`);
}

function main() {
  ensureExists(dreamRoot);
  resetTarget(dreamTargetRoot);
  mkdirSync(dreamTargetRoot, { recursive: true });
  writeRedirectIndex();

  for (const dir of RUNTIME_DIRS) {
    syncDirectory(dir);
  }

  for (const dir of ASSET_DIRS) {
    syncDirectory(path.join('assets', dir));
  }

  for (const file of ASSET_FILES) {
    syncFile(path.join('assets', file));
  }

  for (const dir of MODEL_DIRS) {
    syncDirectory(path.join('assets/models', dir));
  }

  for (const file of TRAINING_FILES) {
    syncFile(path.join('assets/training', file));
  }

  syncPlasmaRuntime();
  rewriteRequiredText(
    path.resolve(dreamTargetRoot, 'adapters/plasma/runtime.js'),
    DREAM_PLASMA_IMPORT,
    D4DA_DREAM_PLASMA_IMPORT,
  );
  rewriteRequiredText(
    path.resolve(dreamTargetRoot, 'core/runtime/pipeline-config.js'),
    DREAM_EMBED_LOCAL_RUNTIME_TEMPLATE,
    D4DA_EMBED_HF_RUNTIME_TEMPLATE,
  );
  rewriteRequiredText(
    path.resolve(dreamTargetRoot, 'app/app.js'),
    DREAM_MODEL_URL_PATH_DEFAULT,
    D4DA_MODEL_URL_HREF_DEFAULT,
  );
  rewriteRequiredText(
    path.resolve(dreamTargetRoot, 'app/training-mode.js'),
    DREAM_TRAINING_MODE_SERVER_AVAILABLE,
    D4DA_TRAINING_MODE_SERVER_UNAVAILABLE,
  );
  rewriteRequiredText(
    path.resolve(dreamTargetRoot, 'app/app.js'),
    DREAM_PROVIDER_CONFIG_URL,
    D4DA_PROVIDER_CONFIG_URL,
  );
}

main();
