import { SEMANTIC_RANKER_V0 } from './models/semantic-ranker-v0.js';
import { buildSemanticFeatureVector } from './semantic-features.js';
import { rankSemanticConcepts } from './semantic-ranker.js';

const SHADER = `
struct Params {
  dim: u32,
  labelCount: u32,
  _pad0: u32,
  _pad1: u32,
};

@group(0) @binding(0) var<storage, read> features: array<f32>;
@group(0) @binding(1) var<storage, read> weights: array<f32>;
@group(0) @binding(2) var<storage, read> bias: array<f32>;
@group(0) @binding(3) var<storage, read_write> scores: array<f32>;
@group(0) @binding(4) var<uniform> params: Params;

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let label = gid.x;
  if (label >= params.labelCount) { return; }
  var sum = bias[label];
  let base = label * params.dim;
  for (var i = 0u; i < params.dim; i = i + 1u) {
    sum = sum + features[i] * weights[base + i];
  }
  scores[label] = sum;
}`;

const STATE = new WeakMap();

export async function rankSemanticConceptsGpu(device, text, opts = {}) {
  if (!device || typeof GPUBufferUsage === 'undefined') return rankSemanticConcepts(text, opts);
  const model = opts.model || SEMANTIC_RANKER_V0;
  const state = getState(device, model);
  if (!state.labels.length) return [];

  const features = buildSemanticFeatureVector(text, model.featureSpec);
  device.queue.writeBuffer(state.featureBuffer, 0, features);

  const encoder = device.createCommandEncoder();
  const pass = encoder.beginComputePass();
  pass.setPipeline(state.pipeline);
  pass.setBindGroup(0, state.bindGroup);
  pass.dispatchWorkgroups(Math.ceil(state.labels.length / 64));
  pass.end();
  encoder.copyBufferToBuffer(state.scoreBuffer, 0, state.readbackBuffer, 0, state.scoreBytes);
  device.queue.submit([encoder.finish()]);

  await state.readbackBuffer.mapAsync(GPUMapMode.READ);
  const raw = new Float32Array(state.readbackBuffer.getMappedRange()).slice(0, state.labels.length);
  state.readbackBuffer.unmap();

  const minScore = opts.minScore ?? model.thresholds?.concept ?? 0.42;
  const rows = [];
  for (let labelIndex = 0; labelIndex < state.labels.length; labelIndex++) {
    const score = 1 / (1 + Math.exp(-raw[labelIndex] * 3.2));
    if (score < minScore) continue;
    rows.push({
      conceptId: state.labels[labelIndex].id,
      label: state.labels[labelIndex].label,
      labelIndex,
      score: Number(score.toFixed(4)),
      rawScore: Number(raw[labelIndex].toFixed(4)),
      modelId: model.modelId,
      backend: 'webgpu',
    });
  }
  rows.sort((a, b) => b.score - a.score || a.conceptId.localeCompare(b.conceptId));
  return rows.slice(0, opts.topK ?? 8);
}

function getState(device, model) {
  let byModel = STATE.get(device);
  if (!byModel) {
    byModel = new WeakMap();
    STATE.set(device, byModel);
  }
  if (byModel.has(model)) return byModel.get(model);

  const labels = model.labels || [];
  const dim = model.featureSpec?.dim || 512;
  const weights = new Float32Array(labels.length * dim);
  const bias = new Float32Array(labels.length);
  for (let i = 0; i < labels.length; i++) {
    const row = model.weights?.[i] || [];
    if (Array.isArray(row)) {
      for (let j = 0; j < Math.min(dim, row.length); j++) weights[i * dim + j] = row[j];
    } else if (row.indices && row.values) {
      for (let j = 0; j < Math.min(row.indices.length, row.values.length); j++) {
        const col = row.indices[j];
        if (col >= 0 && col < dim) weights[i * dim + col] = row.values[j];
      }
    }
    bias[i] = model.bias?.[i] || 0;
  }

  const featureBuffer = device.createBuffer({ size: dim * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
  const weightBuffer = upload(device, weights, GPUBufferUsage.STORAGE);
  const biasBuffer = upload(device, bias.length ? bias : new Float32Array([0]), GPUBufferUsage.STORAGE);
  const scoreBytes = Math.max(4, labels.length * 4);
  const scoreBuffer = device.createBuffer({ size: scoreBytes, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
  const readbackBuffer = device.createBuffer({ size: scoreBytes, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  const paramsBuffer = upload(device, new Uint32Array([dim, labels.length, 0, 0]), GPUBufferUsage.UNIFORM);
  const module = device.createShaderModule({ code: SHADER });
  const layout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
      { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
      { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
      { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
      { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
    ],
  });
  const pipeline = device.createComputePipeline({
    layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
    compute: { module, entryPoint: 'main' },
  });
  const bindGroup = device.createBindGroup({
    layout,
    entries: [
      { binding: 0, resource: { buffer: featureBuffer } },
      { binding: 1, resource: { buffer: weightBuffer } },
      { binding: 2, resource: { buffer: biasBuffer } },
      { binding: 3, resource: { buffer: scoreBuffer } },
      { binding: 4, resource: { buffer: paramsBuffer } },
    ],
  });

  const state = { labels, featureBuffer, scoreBuffer, readbackBuffer, scoreBytes, pipeline, bindGroup };
  byModel.set(model, state);
  return state;
}

function upload(device, data, usage) {
  const buffer = device.createBuffer({
    size: Math.max(4, data.byteLength),
    usage: usage | GPUBufferUsage.COPY_DST,
  });
  device.queue.writeBuffer(buffer, 0, data);
  return buffer;
}
