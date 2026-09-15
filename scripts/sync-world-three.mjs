import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Keep the static world independent of CDNs and the forecasting app's bundler.
const require = createRequire(import.meta.url);
const build = dirname(require.resolve('three'));
const root = fileURLToPath(new URL('../', import.meta.url));
const target = join(root, 'sites/d4da-com/vendor/three');
const { version } = JSON.parse(readFileSync(join(build, '../package.json'), 'utf8'));
mkdirSync(target, { recursive: true });
for (const file of ['three.core.js', 'three.webgpu.js']) {
  copyFileSync(join(build, file), join(target, file));
}
copyFileSync(join(build, '../LICENSE'), join(target, 'LICENSE'));
writeFileSync(join(target, 'version.json'), JSON.stringify({ package: 'three', version }, null, 2) + '\n');
