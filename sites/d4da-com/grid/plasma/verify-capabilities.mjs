#!/usr/bin/env node
import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { assertCapabilityRegistry } from '@deco/plasma/runtime';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../../../..');
const registryPath = path.join(repoRoot, 'public/labs/grid/plasma/capabilities.grid.v0.json');
const requiredSlots = [
  'context.perceive',
  'intent.project',
  'semantic.decompose',
  'candidate.select',
  'graph.compose',
  'style.condition',
  'target.materialize',
  'target.validate',
  'target.render',
];

const registry = JSON.parse(await readFile(registryPath, 'utf8'));
assertCapabilityRegistry(registry);

const errors = [];
const slots = new Set();

for (const capability of registry.capabilities) {
  slots.add(capability.stageSlot);
  await verifyImplementationRef(capability.implementationRef, errors);
  await verifySchemaRef(capability.TinSchemaRef, errors);
  await verifySchemaRef(capability.ToutSchemaRef, errors);
  await verifyConformanceBundle(capability.conformanceBundle, capability.stageSlot, errors);
}

for (const slot of requiredSlots) {
  if (!slots.has(slot)) errors.push(`missing Grid capability for Plasma slot ${slot}`);
}

if (errors.length) {
  console.error(JSON.stringify({ ok: false, errors }, null, 2));
  process.exit(1);
}

console.log(JSON.stringify({
  ok: true,
  profileId: registry.profileId,
  capabilities: registry.capabilities.length,
  stageSlots: requiredSlots.length,
}, null, 2));

async function verifyImplementationRef(ref, errors) {
  const parsed = parseLocalRef(ref);
  if (!parsed) {
    errors.push(`implementationRef must be local://path#export: ${ref}`);
    return;
  }
  const filePath = path.join(repoRoot, parsed.localPath);
  try {
    await access(filePath);
    const mod = await import(pathToFileURL(filePath).href);
    if (!(parsed.exportName in mod)) {
      errors.push(`implementationRef export missing: ${ref}`);
    }
  } catch (error) {
    errors.push(`implementationRef unreadable: ${ref} (${error.message})`);
  }
}

async function verifySchemaRef(ref, errors) {
  if (!ref) return;
  const prefix = 'grid://schemas/';
  if (!ref.startsWith(prefix)) {
    errors.push(`unsupported schemaRef ${ref}`);
    return;
  }
  const filePath = path.join(repoRoot, 'public/labs/grid/schemas', ref.slice(prefix.length));
  try {
    const schema = JSON.parse(await readFile(filePath, 'utf8'));
    if (!schema.$schema || !schema.$id) errors.push(`schemaRef missing $schema/$id: ${ref}`);
  } catch (error) {
    errors.push(`schemaRef unreadable: ${ref} (${error.message})`);
  }
}

async function verifyConformanceBundle(ref, stageSlot, errors) {
  if (!ref) return;
  try {
    const bundle = JSON.parse(await readFile(path.join(repoRoot, ref), 'utf8'));
    if (bundle.schemaVersion !== 'plasma.conformance-bundle.v0') {
      errors.push(`conformance bundle ${ref} has invalid schemaVersion`);
    }
    if (!Array.isArray(bundle.stageSlots) || !bundle.stageSlots.includes(stageSlot)) {
      errors.push(`conformance bundle ${ref} missing slot ${stageSlot}`);
    }
  } catch (error) {
    errors.push(`conformance bundle unreadable: ${ref} (${error.message})`);
  }
}

function parseLocalRef(ref) {
  const match = /^local:\/\/([^#]+)#(.+)$/.exec(String(ref || ''));
  if (!match) return null;
  return { localPath: match[1], exportName: match[2] };
}

