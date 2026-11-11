// One run: its answer, the settings and hardware that produced it, its timing
// and whatever internals were recorded, under one identity. Everything here is
// a pure function over that object. There is no page, no GPU and no Doppler
// import, so a saved run can be opened, branched from and compared anywhere.

export const RUN_SCHEMA = 'doppler.observatory.run/v1';

// Sampling settings a replay must repeat for its tokens to mean the same thing.
const REPLAY_SAMPLING = ['temperature', 'topK', 'topP', 'repetitionPenalty', 'repetitionPenaltyWindow', 'presencePenalty', 'useChatTemplate'];
const MAX_RUN_TOKENS = 65536;
const MAX_LAYER_VALUES = 64 * 1024 * 1024;

const clone = (value) => (value == null ? null : JSON.parse(JSON.stringify(value)));
const isCount = (value) => Number.isSafeInteger(value) && value >= 0;
const isTokenList = (value) => Array.isArray(value) && value.length <= MAX_RUN_TOKENS && value.every(isCount);
const finite = (value) => (Number.isFinite(value) ? value : null);

async function digest(value) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value)));
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

function toBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

function fromBase64(text) {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

// Layer outputs from a Doppler activation trace, packed as 32-bit floats in
// position → layer → component order. A position and layer that was not saved
// is listed in `missing`; it is never stored as zeros.
function packLayerOutputs(trace) {
  if (!trace?.frames?.length) return null;
  const { layers, width } = trace.geometry;
  const rows = new Map();
  for (const frame of trace.frames) {
    if (frame.role !== 'layer-output' || frame.status !== 'captured' || !frame.values) continue;
    for (let i = 0; i < frame.tokenIds.length; i++) {
      const key = `${frame.tokenStart + i}/${frame.layer}`;
      rows.set(key, { values: frame.values, offset: i * width });
    }
  }
  const positions = [...new Set([...rows.keys()].map((key) => Number(key.split('/')[0])))].sort((a, b) => a - b);
  if (!positions.length) return null;
  const data = new Float32Array(positions.length * layers * width);
  const missing = [];
  positions.forEach((position, p) => {
    for (let layer = 0; layer < layers; layer++) {
      const row = rows.get(`${position}/${layer}`);
      const base = (p * layers + layer) * width;
      if (!row) { missing.push([position, layer]); data.fill(NaN, base, base + width); continue; }
      for (let i = 0; i < width; i++) data[base + i] = Number(row.values[row.offset + i]);
    }
  });
  return { layers, width, positions, missing, encoding: 'f32-le-base64', data: toBase64(new Uint8Array(data.buffer)) };
}

// The vector one layer produced at one token position, or null when it was not saved.
export function layerVector(run, position, layer) {
  const saved = run.layerOutputs;
  if (!saved) return null;
  const p = saved.positions.indexOf(position);
  if (p < 0 || layer < 0 || layer >= saved.layers || saved.missing.some(([mp, ml]) => mp === position && ml === layer)) return null;
  saved.decoded ??= new Float32Array(fromBase64(saved.data).buffer);
  const base = (p * saved.layers + layer) * saved.width;
  return saved.decoded.subarray(base, base + saved.width);
}

// Per-step GPU time as the runtime measured it. Kernel labels such as
// "matmul:qkv_proj:L3" are summed across layers into "matmul:qkv_proj".
function gpuTiming(policy, stats) {
  if (!policy?.gpuTimestampQueries) return null;
  const steps = (stats?.decodeProfileSteps ?? []).filter((entry) => entry?.timings).map((entry) => {
    const kernels = {};
    for (const [label, ms] of Object.entries(entry.timings)) {
      if (!Number.isFinite(ms)) continue;
      const name = label.replace(/:L\d+$/, '');
      kernels[name] = (kernels[name] ?? 0) + ms;
    }
    return { step: entry.step, totalMs: Object.values(kernels).reduce((sum, ms) => sum + ms, 0), kernels };
  });
  // null means the runtime did not measure it. It is not a time of zero.
  return { decodeMs: finite(stats?.gpuTimeDecodeMs), prefillMs: finite(stats?.gpuTimePrefillMs), steps };
}

// Builds a run from a Doppler inspection receipt.
export async function createRun({ receipt, prompt, environment = {}, parent = null, createdAt = new Date().toISOString() }) {
  const identity = receipt.fingerprint?.identity ?? {};
  const evidence = receipt.generationEvidence ?? {};
  const stats = evidence.stats ?? {};
  const records = Array.isArray(receipt.tokens) && receipt.tokens.length === receipt.generatedTokenIds.length ? receipt.tokens : null;
  const run = {
    schema: RUN_SCHEMA,
    id: null,
    createdAt,
    prompt: String(prompt ?? ''),
    parent: parent ? clone(parent) : null,
    model: { modelId: identity.artifact?.modelId ?? null, manifestHash: identity.artifact?.manifestHash ?? null, tokenizerDigest: identity.tokenizer?.digest ?? null },
    sampling: clone(evidence.generationConfig),
    observation: {
      policyId: receipt.policy?.id ?? null,
      modifiesExecution: receipt.policy?.modifiesExecution ?? null,
      performanceRepresentative: receipt.policy?.performanceRepresentative ?? null,
      captureSelection: clone(receipt.activationTrace?.activity?.selection ?? null),
    },
    environment: {
      runtimeVersion: environment.runtimeVersion ?? null,
      runtimeCommit: environment.runtimeCommit ?? null,
      // 'hosted', or 'preview' for an unqualified build; null in runs saved before this was recorded.
      runtimeChannel: environment.runtimeChannel ?? null,
      userAgent: environment.userAgent ?? null,
      adapter: clone(evidence.backendIdentity?.adapter ?? null),
      activationDtype: evidence.backendIdentity?.activationDtype ?? null,
      kernelPathId: evidence.backendIdentity?.kernelPathId ?? null,
    },
    // Exact IDs the model was given before its first token; null when the runtime did not report them.
    inputTokenIds: receipt.inputTokenIds ? [...receipt.inputTokenIds] : null,
    outputText: receipt.outputText ?? '',
    tokens: receipt.generatedTokenIds.map((tokenId, index) => ({
      index,
      tokenId,
      text: records?.[index]?.text ?? null,
      probability: finite(records?.[index]?.probability),
      candidates: records ? (records[index].topCandidates ?? []).map((c) => ({ tokenId: c.tokenId, text: c.text, probability: c.probability })) : null,
    })),
    timing: {
      // Wall time from a tier that changes execution is not a speed measurement.
      representative: receipt.performanceRepresentative === true,
      wallMs: finite(receipt.wallTimingMs),
      timeToFirstTokenMs: finite(stats.ttftMs),
      prefillMs: finite(stats.prefillTimeMs),
      prefillTokens: stats.prefillTokens ?? null,
      decodeMs: finite(stats.decodeTimeMs),
      decodeTokens: stats.decodeTokens ?? null,
      stopReason: stats.stopReason ?? null,
      gpu: gpuTiming(receipt.policy, stats),
    },
    layerOutputs: packLayerOutputs(receipt.activationTrace),
  };
  run.id = `run-${(await digest({ ...run, layerOutputs: run.layerOutputs?.data ?? null })).slice(0, 16)}`;
  return run;
}

// Checks a run that came from a file. Throws with the reason a person can act on.
export function validateRun(run) {
  const fail = (why) => { throw new Error(`This is not a run this page can open: ${why}.`); };
  if (!run || typeof run !== 'object' || Array.isArray(run)) fail('the file does not hold a run');
  if (typeof run.schema !== 'string') fail('the file does not say what it holds');
  if (run.schema !== RUN_SCHEMA) fail(`its format is "${run.schema.slice(0, 60)}", not ${RUN_SCHEMA}`);
  if (typeof run.id !== 'string' || !/^run-[0-9a-f]{16}$/.test(run.id)) fail('it has no run identity');
  if (!run.model || !run.environment || !run.observation || !run.timing) fail('it is missing its model, environment, observation or timing');
  if (!(run.inputTokenIds === null || isTokenList(run.inputTokenIds))) fail('its input tokens are malformed');
  if (!Array.isArray(run.tokens) || run.tokens.length > MAX_RUN_TOKENS) fail('its answer tokens are malformed');
  run.tokens.forEach((token, index) => {
    if (token?.index !== index || !isCount(token.tokenId) || !(token.text === null || typeof token.text === 'string')
      || !(token.probability === null || (Number.isFinite(token.probability) && token.probability >= 0 && token.probability <= 1.000001))
      || !(token.candidates === null || (Array.isArray(token.candidates) && token.candidates.length <= 256
        && token.candidates.every((c) => isCount(c?.tokenId) && typeof c.text === 'string' && Number.isFinite(c.probability))))) {
      fail(`answer token ${index} is malformed`);
    }
  });
  if (run.parent !== null && (typeof run.parent?.runId !== 'string' || !isCount(run.parent.index) || !isCount(run.parent.tokenId))) fail('its branch point is malformed');
  const saved = run.layerOutputs;
  if (saved !== null) {
    if (!saved || !isCount(saved.layers) || !isCount(saved.width) || !isTokenList(saved.positions) || !Array.isArray(saved.missing)
      || saved.encoding !== 'f32-le-base64' || typeof saved.data !== 'string') fail('its layer outputs are malformed');
    const values = saved.positions.length * saved.layers * saved.width;
    if (values > MAX_LAYER_VALUES || Math.ceil(values * 4 / 3) * 4 !== saved.data.length) fail('its layer outputs do not match their declared size');
  }
  const gpu = run.timing.gpu;
  if (gpu !== null && (!Array.isArray(gpu?.steps) || gpu.steps.length > MAX_RUN_TOKENS || gpu.steps.some((s) => !Number.isFinite(s?.totalMs) || !s.kernels || typeof s.kernels !== 'object'))) {
    fail('its GPU timing is malformed');
  }
  return run;
}

// A run as a file: the decoded copy of the layer outputs is working state, not content.
export function serializeRun(run) {
  return JSON.stringify(run, (key, value) => (key === 'decoded' ? undefined : value));
}

// What the model could have said at one answer token: the listed candidates,
// which of them have been run as branches, and how much probability the list
// leaves out. Returns null when the run recorded no probabilities.
export function alternatives(run, index, runs = []) {
  const token = run.tokens[index];
  if (!token?.candidates) return null;
  const branches = runs.filter((other) => other.parent?.runId === run.id && other.parent.index === index);
  const listed = token.candidates.reduce((sum, c) => sum + c.probability, 0);
  return {
    candidates: token.candidates.map((c) => ({
      ...c,
      state: c.tokenId === token.tokenId ? 'taken' : branches.some((b) => b.parent.tokenId === c.tokenId) ? 'run' : 'not-run',
      branchRunId: branches.find((b) => b.parent.tokenId === c.tokenId)?.id ?? null,
    })),
    // Probability on tokens outside the list. They exist; they are just not shown.
    unlistedProbability: Math.max(0, 1 - listed),
    takenListed: token.candidates.some((c) => c.tokenId === token.tokenId),
  };
}

// The request that replays a run up to one answer token, puts a different token
// there, and continues. The prefix is the exact token IDs, never re-tokenized text.
export function forkRequest(run, index, tokenId) {
  const token = run.tokens[index];
  if (!token) throw new Error('There is no answer token at that position.');
  if (!run.inputTokenIds) throw new Error('This run did not keep the exact tokens it was given, so it cannot be continued from a chosen token.');
  if (tokenId === token.tokenId) throw new Error('That is the token the run already took.');
  const limit = run.sampling?.maxTokens;
  const remaining = Number.isSafeInteger(limit) ? limit - index - 1 : null;
  if (remaining === null) throw new Error('This run did not record its length limit, so a branch cannot be given the same one.');
  if (remaining < 1) throw new Error('The run\'s length limit leaves no room to continue after this token.');
  const generation = { maxTokens: remaining };
  for (const name of REPLAY_SAMPLING) if (run.sampling[name] !== undefined && run.sampling[name] !== null) generation[name] = run.sampling[name];
  const candidate = token.candidates?.find((c) => c.tokenId === tokenId) ?? null;
  return {
    inputTokenIds: [...run.inputTokenIds, ...run.tokens.slice(0, index).map((t) => t.tokenId), tokenId],
    generation,
    parent: { runId: run.id, index, replacedTokenId: token.tokenId, tokenId, tokenText: candidate?.text ?? null, probability: candidate?.probability ?? null },
  };
}

// A trunk and the branches run from it, nested. Branches of branches hang from their own parent.
export function forest(root, runs) {
  return {
    run: root,
    branches: runs.filter((other) => other.parent?.runId === root.id)
      .sort((a, b) => a.parent.index - b.parent.index || a.createdAt.localeCompare(b.createdAt))
      .map((child) => forest(child, runs)),
  };
}

const sameList = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((value, i) => value === b[i]);

function firstListDifference(a, b) {
  const length = Math.max(a.length, b.length);
  for (let i = 0; i < length; i++) if (a[i] !== b[i]) return i;
  return null;
}

// Compares two saved runs of the same model on the same input. It reports the
// first place they were observed to differ, by answer token and by layer. That
// is where a difference first shows, not a finding about what caused it.
export function compareRuns(a, b, { tolerance = 1e-3 } = {}) {
  const blockers = [];
  if (!a.model.manifestHash || a.model.manifestHash !== b.model.manifestHash) blockers.push('The two runs used different model files.');
  if (a.model.tokenizerDigest !== b.model.tokenizerDigest) blockers.push('The two runs used different tokenizers.');
  if (!a.inputTokenIds || !b.inputTokenIds) blockers.push('At least one run did not keep the exact tokens it was given.');
  else if (!sameList(a.inputTokenIds, b.inputTokenIds)) blockers.push(`The two runs were given different input tokens (they first differ at input token ${firstListDifference(a.inputTokenIds, b.inputTokenIds) + 1}).`);
  const samplingFields = [...new Set([...Object.keys(a.sampling ?? {}), ...Object.keys(b.sampling ?? {})])]
    .filter((key) => JSON.stringify(a.sampling?.[key]) !== JSON.stringify(b.sampling?.[key]));
  if (samplingFields.length) blockers.push(`The two runs used different sampling settings (${samplingFields.join(', ')}).`);

  // What differs between the two runs' circumstances. These are what a comparison is for.
  const circumstances = [];
  const note = (field, left, right) => { if (JSON.stringify(left) !== JSON.stringify(right)) circumstances.push({ field, a: left ?? null, b: right ?? null }); };
  note('Runtime version', a.environment.runtimeVersion, b.environment.runtimeVersion);
  note('Runtime commit', a.environment.runtimeCommit, b.environment.runtimeCommit);
  note('Runtime channel', a.environment.runtimeChannel ?? null, b.environment.runtimeChannel ?? null);
  note('Graphics adapter', a.environment.adapter, b.environment.adapter);
  note('Browser', a.environment.userAgent, b.environment.userAgent);
  note('Activation precision', a.environment.activationDtype, b.environment.activationDtype);
  note('Kernel path', a.environment.kernelPathId, b.environment.kernelPathId);
  note('Observation tier', a.observation.policyId, b.observation.policyId);
  if (blockers.length) return { comparable: false, blockers, circumstances, tokens: null, layers: null };

  const idsA = a.tokens.map((t) => t.tokenId);
  const idsB = b.tokens.map((t) => t.tokenId);
  const firstToken = firstListDifference(idsA, idsB);
  const tokens = {
    lengths: [idsA.length, idsB.length],
    firstDifference: firstToken,
    a: firstToken === null ? null : a.tokens[firstToken] ?? null,
    b: firstToken === null ? null : b.tokens[firstToken] ?? null,
  };

  let layers = null;
  let layersUnavailable = null;
  const la = a.layerOutputs;
  const lb = b.layerOutputs;
  if (!la || !lb) layersUnavailable = 'At least one run did not record layer outputs, so the runs can only be compared by their tokens.';
  else if (la.layers !== lb.layers || la.width !== lb.width) layersUnavailable = 'The two runs recorded layer outputs of different shapes.';
  else {
    // Once the answers differ, later positions were given different tokens, so
    // their layer outputs are no longer the same question asked twice.
    const lastComparable = firstToken === null ? Infinity : a.inputTokenIds.length + firstToken - 1;
    const positions = la.positions.filter((position) => lb.positions.includes(position) && position <= lastComparable);
    const relative = [];
    let first = null;
    let firstAny = null;
    let unrecorded = 0;
    for (const position of positions) {
      const row = [];
      for (let layer = 0; layer < la.layers; layer++) {
        const va = layerVector(a, position, layer);
        const vb = layerVector(b, position, layer);
        if (!va || !vb) { row.push(null); unrecorded++; continue; }
        let diff = 0; let na = 0; let nb = 0;
        for (let i = 0; i < va.length; i++) { const d = va[i] - vb[i]; diff += d * d; na += va[i] * va[i]; nb += vb[i] * vb[i]; }
        const scale = Math.sqrt(Math.max(na, nb));
        const value = scale > 0 ? Math.sqrt(diff) / scale : (diff > 0 ? Infinity : 0);
        row.push(Number.isFinite(value) ? value : null);
        if (!Number.isFinite(value)) { unrecorded++; continue; }
        if (firstAny === null && value > 0) firstAny = { position, layer, relative: value };
        if (first === null && value > tolerance) first = { position, layer, relative: value };
      }
      relative.push(row);
    }
    layers = { positions, layerCount: la.layers, relative, tolerance, firstAboveTolerance: first, firstNonzero: firstAny, unrecorded };
  }
  return { comparable: true, blockers, circumstances, tokens, layers, layersUnavailable };
}

// Per-step GPU time for a run, or why there is none. Decode step s produces
// answer token s; the first answer token comes out of reading the prompt.
export function stepTimings(run) {
  const gpu = run.timing?.gpu;
  if (!gpu) return { available: false, reason: 'This run was recorded without GPU timing.' };
  if (!gpu.steps.length) return { available: false, reason: 'The runtime reported no timed steps for this run.' };
  const kernels = {};
  for (const step of gpu.steps) for (const [name, ms] of Object.entries(step.kernels)) kernels[name] = (kernels[name] ?? 0) + ms;
  return {
    available: true,
    steps: gpu.steps.map((step) => ({ ...step, tokenIndex: step.step, tokenText: run.tokens[step.step]?.text ?? null })),
    kernels: Object.entries(kernels).sort((x, y) => y[1] - x[1]).map(([name, ms]) => ({ name, ms })),
    decodeGpuMs: gpu.decodeMs,
    // Reading the prompt is not timed on the GPU by the runtime today.
    prefillGpuMs: gpu.prefillMs,
    decodeWallMs: run.timing.decodeMs,
  };
}
