import { readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));

function run(cmd, args) {
  const result = spawnSync(cmd, args, {
    cwd: repoRoot,
    stdio: 'inherit',
    env: process.env,
  });
  if (result.status !== 0) {
    process.exit(result.status || 1);
  }
}

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    const st = statSync(path);
    if (st.isDirectory()) walk(path, out);
    else if (/\.(m?js)$/.test(name)) out.push(path);
  }
  return out;
}

run(process.execPath, ['public/labs/grid/dream/test-intents.mjs']);
run(process.execPath, ['public/labs/grid/dream/test-semantic-reducer.mjs']);
run(process.execPath, ['public/labs/grid/dream/test-intent-classifiers.mjs']);
run(process.execPath, ['public/labs/grid/dream/test-intent-coverage.mjs']);
run(process.execPath, ['public/labs/grid/dream/test-world-fixtures.mjs']);
run(process.execPath, ['public/labs/grid/dream/test-plasma-stage-slots.mjs']);
run(process.execPath, ['public/labs/grid/plasma/verify-capabilities.mjs']);
run(process.execPath, ['scripts/verify-vendored-plasma.mjs']);
run(process.execPath, ['public/labs/grid/engine/test-scene-spec.mjs']);
run(process.execPath, ['public/labs/grid/app/test-random-prompts.mjs']);

for (const path of walk(root).sort()) {
  run(process.execPath, ['--check', relative(repoRoot, path)]);
}

console.log('grid:check passed');
