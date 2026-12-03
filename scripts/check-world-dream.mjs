import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..');
const dreamRoot = path.resolve(repoRoot, 'sites/d4da-com/dream');
const dopplerRoot = path.resolve(repoRoot, 'sites/d4da-com/doppler');
const modelId = 'google-embeddinggemma-300m-q4k-ehf16-af32';
const expectedRevision = 'a387fc42915f894df4548bf2dc2e4c3dbf564c25';
const expectedManifestSha256 = 'e4774b095acbc9bc3425c1491b69afe2071c722554b84b5e76f8e29d8159c52d';
const expectedBaseUrl =
  `https://huggingface.co/clocksmith/rdrr/resolve/${expectedRevision}/models/${modelId}`;

function fail(message) {
  throw new Error(`Dream world hosting contract: ${message}`);
}

const pipelineConfigPath = path.resolve(dreamRoot, 'core/runtime/pipeline-config.js');
if (!existsSync(pipelineConfigPath)) {
  fail('synced pipeline config is missing');
}

const pipelineConfigSource = readFileSync(pipelineConfigPath, 'utf8');
if (!pipelineConfigSource.includes(
  `runtimeBaseUrlTemplate: "https://huggingface.co/clocksmith/rdrr/resolve/${expectedRevision}/models/{modelId}"`
)) {
  fail(`EmbeddingGemma runtime is not pinned to revision ${expectedRevision}`);
}

const response = await fetch(`${expectedBaseUrl}/manifest.json`, { redirect: 'follow' });
if (!response.ok) {
  fail(`manifest fetch returned HTTP ${response.status}`);
}
const manifestBytes = Buffer.from(await response.arrayBuffer());
const manifestSha256 = createHash('sha256').update(manifestBytes).digest('hex');
if (manifestSha256 !== expectedManifestSha256) {
  fail(`manifest digest mismatch: expected ${expectedManifestSha256}, received ${manifestSha256}`);
}

// Use the same RDRR parser as Doppler's runtime after checking the original bytes.
const parserUrl = pathToFileURL(path.resolve(dopplerRoot, 'src/formats/rdrr/index.js')).href;
const { parseManifest } = await import(parserUrl);
const manifest = parseManifest(manifestBytes.toString('utf8'));
if (manifest.modelId !== modelId) {
  fail(`manifest modelId mismatch: expected ${modelId}, received ${String(manifest.modelId)}`);
}

const dopplerConfigUrl = pathToFileURL(
  path.resolve(dopplerRoot, 'src/inference/pipelines/text/config.js')
).href;
const { parseModelConfigFromManifest } = await import(dopplerConfigUrl);
parseModelConfigFromManifest(manifest, {});

console.log(
  `Dream world hosting contract passed: ${modelId} revision=${expectedRevision} manifest=sha256:${manifestSha256}`
);
