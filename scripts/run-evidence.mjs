import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { sha256, sourceEvidence } from './room-evidence.mjs';

/** Shared command receipts. A new attempt gets a new directory, including failures. */
export async function startRun(root, kind, command, inputs = {}) {
  const startedAt = new Date().toISOString();
  const id = startedAt.replaceAll(':', '-') + '-' + randomUUID().slice(0, 8);
  const directory = path.join(root, 'artifacts', kind, id);
  await fs.mkdir(directory, { recursive: true });
  const receipt = { schema: 'd4da.command-run/v1', id, startedAt, command, inputs,
    source: await sourceEvidence(root), environment: { node: process.version, platform: process.platform,
      architecture: process.arch, osRelease: os.release(), cpu: os.cpus()[0]?.model ?? null,
      logicalCpus: os.cpus().length, totalMemoryBytes: os.totalmem() } };
  await fs.writeFile(path.join(directory, 'started.json'), JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx' });
  return { directory, receipt };
}

export async function finishRun(run, outcome) {
  const receipt = { ...run.receipt, completedAt: new Date().toISOString(), ...outcome };
  const bytes = Buffer.from(JSON.stringify(receipt, null, 2) + '\n');
  await fs.writeFile(path.join(run.directory, 'report.json'), bytes, { flag: 'wx' });
  await fs.writeFile(path.join(run.directory, 'report.sha256'), sha256(bytes) + '\n', { flag: 'wx' });
  return receipt;
}
