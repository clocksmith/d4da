/**
 * Stage provider loading, Doppler pipeline auto-injection, and compose registry.
 * Extracted mechanically from app.js -- no logic changes.
 */

import { createWebDopplerPipelineFromModelUrl } from "../adapters/doppler/prefill-pipeline-web.js";
import {
  createDopplerIntentPosteriorHeadProvider,
  createDopplerDiffusionBridgeProvider,
  createDopplerEnergyComposeProvider,
  createDopplerSynthesisProvider
} from "../adapters/doppler/dream-stage-providers.js";
import { createEnergyComposeRegistry } from "../core/runtime/energy-compose-registry.js";
import { composeFromPriors } from "../core/runtime/compose-from-priors.js";
import { DREAM_AS_PLASMA_PROFILE_ID } from "../adapters/plasma/runtime.js";

function isObj(v) { return !!v && typeof v === "object" && !Array.isArray(v); }
function cloneJSON(v) { return JSON.parse(JSON.stringify(v)); }

// Module-level cached state
let DOPPLER_DIFFUSION_BRIDGE_PROVIDER = null;
let DOPPLER_SYNTHESIS_PROVIDER = null;
let DOPPLER_ENERGY_COMPOSE_PROVIDER = null;
let DOPPLER_INTENT_POSTERIOR_PROVIDER = null;
let DOPPLER_DIFFUSION_BRIDGE_PIPELINE = null;
let DOPPLER_SYNTHESIS_PIPELINE = null;
let DOPPLER_ENERGY_COMPOSE_PIPELINE = null;
let DOPPLER_INTENT_POSTERIOR_PIPELINE = null;
let AUTO_INJECT_STAGE_PROVIDERS_PROMISE = null;
let ENERGY_COMPOSE_REGISTRY = null;
let DIFFUSION_COMPOSE_PROVIDER = null;
let IPH_ROLLOUT_EVALS_CACHE = null;
let IPH_ROLLOUT_EVALS_LOAD_PROMISE = null;

// INTENT_POSTERIOR_HEAD_PROVIDER is shared with app.js via accessors.
let _getIPHP = () => null;
let _setIPHP = () => {};
export function bindIntentPosteriorHeadProviderAccessors(getFn, setFn) { _getIPHP = getFn; _setIPHP = setFn; }

export function getDopplerIntentPosteriorPipeline() { return DOPPLER_INTENT_POSTERIOR_PIPELINE; }

export { DREAM_AS_PLASMA_PROFILE_ID };

// ---- URL param helpers ----

export function parseOptionalBooleanParam(rawValue) {
  const raw = String(rawValue || "").trim().toLowerCase();
  if (!raw) return null;
  if (raw === "1" || raw === "true" || raw === "yes" || raw === "on") return true;
  if (raw === "0" || raw === "false" || raw === "no" || raw === "off") return false;
  return null;
}

export function resolveStageBackend(URL_STAGE_BACKEND_PARAM, DEFAULT_STAGE_BACKEND) {
  const params = new URLSearchParams(location.search);
  const raw = String(params.get(URL_STAGE_BACKEND_PARAM) || globalThis.__DREAM_STAGE_BACKEND__ || DEFAULT_STAGE_BACKEND).trim().toLowerCase();
  return raw === "linear" ? "linear" : "doppler";
}

export function resolveRenderBackend(URL_RENDER_BACKEND_PARAM) {
  const params = new URLSearchParams(location.search);
  return String(params.get(URL_RENDER_BACKEND_PARAM) || "browser_bundle").trim().toLowerCase() || "browser_bundle";
}

export function allowAutoStageProviderInjection(URL_AUTO_STAGE_PROVIDERS_PARAM) {
  const params = new URLSearchParams(location.search);
  const paramValue = params.get(URL_AUTO_STAGE_PROVIDERS_PARAM);
  const globalValue = globalThis.__DREAM_ALLOW_AUTO_STAGE_PROVIDER_INJECTION__;
  const override = parseOptionalBooleanParam(paramValue != null ? paramValue : globalValue);
  if (override != null) return override;
  return true;
}

export function parseUrlRuntimeConfig(URL_RUNTIME_PROFILE_PARAM) {
  const params = new URLSearchParams(location.search);
  const runtimeProfile = String(params.get(URL_RUNTIME_PROFILE_PARAM) || "").trim();
  return { mode: "plasma", profile: runtimeProfile || DREAM_AS_PLASMA_PROFILE_ID };
}

// ---- IPH rollout gates ----

export async function loadIphRolloutEvals(DEFAULT_IPH_ROLLOUT_EVALS_URL) {
  if (IPH_ROLLOUT_EVALS_CACHE) return IPH_ROLLOUT_EVALS_CACHE;
  if (IPH_ROLLOUT_EVALS_LOAD_PROMISE) return IPH_ROLLOUT_EVALS_LOAD_PROMISE;
  IPH_ROLLOUT_EVALS_LOAD_PROMISE = (async () => {
    const res = await fetch(DEFAULT_IPH_ROLLOUT_EVALS_URL, { method: "GET" });
    if (!res.ok) throw new Error(`IPH rollout evals fetch failed ${res.status} ${DEFAULT_IPH_ROLLOUT_EVALS_URL}`);
    const json = await res.json();
    if (!isObj(json?.metrics)) throw new Error("IPH rollout evals payload missing metrics object");
    IPH_ROLLOUT_EVALS_CACHE = json.metrics;
    return IPH_ROLLOUT_EVALS_CACHE;
  })();
  return IPH_ROLLOUT_EVALS_LOAD_PROMISE;
}

export async function assertIphRolloutGates(DEFAULT_IPH_ROLLOUT_EVALS_URL, DEFAULT_IPH_ROLLOUT_THRESHOLDS) {
  const enforce = !!globalThis.__DREAM_IPH_ENFORCE_ROLLOUT_GATES__;
  if (!enforce) return;
  const evals = isObj(globalThis.__DREAM_IPH_ROLLOUT_EVALS__)
    ? globalThis.__DREAM_IPH_ROLLOUT_EVALS__
    : await loadIphRolloutEvals(DEFAULT_IPH_ROLLOUT_EVALS_URL);
  if (!isObj(evals)) throw new Error("IPH rollout gates required: set window.__DREAM_IPH_ROLLOUT_EVALS__ with calibration/capability/policy/latency/accept metrics");
  const overrides = isObj(globalThis.__DREAM_IPH_ROLLOUT_THRESHOLDS__) ? globalThis.__DREAM_IPH_ROLLOUT_THRESHOLDS__ : {};
  const t = { ...DEFAULT_IPH_ROLLOUT_THRESHOLDS, ...overrides };
  const failures = [];
  if (!(Number.isFinite(Number(evals.calibrationError)) && Number(evals.calibrationError) <= t.maxCalibrationError)) failures.push(`calibrationError<=${t.maxCalibrationError}`);
  if (!(Number.isFinite(Number(evals.capabilityPrecision)) && Number(evals.capabilityPrecision) >= t.minCapabilityPrecision)) failures.push(`capabilityPrecision>=${t.minCapabilityPrecision}`);
  if (!(Number.isFinite(Number(evals.capabilityRecall)) && Number(evals.capabilityRecall) >= t.minCapabilityRecall)) failures.push(`capabilityRecall>=${t.minCapabilityRecall}`);
  if (!(Number.isFinite(Number(evals.policyPassRate)) && Number(evals.policyPassRate) >= t.minPolicyPassRate)) failures.push(`policyPassRate>=${t.minPolicyPassRate}`);
  if (!(Number.isFinite(Number(evals.p95LatencyMs)) && Number(evals.p95LatencyMs) <= t.maxP95LatencyMs)) failures.push(`p95LatencyMs<=${t.maxP95LatencyMs}`);
  if (!(Number.isFinite(Number(evals.endToEndAcceptRate)) && Number(evals.endToEndAcceptRate) >= t.minEndToEndAcceptRate)) failures.push(`endToEndAcceptRate>=${t.minEndToEndAcceptRate}`);
  if (failures.length) throw new Error(`IPH rollout gate failed: ${failures.join(", ")}`);
}

// ---- Injected providers/pipelines ----

export function getInjectedStageProviders() { const p = globalThis.__DREAM_STAGE_PROVIDERS__; return isObj(p) ? p : null; }
export function getInjectedStagePipelines() { const p = globalThis.__DREAM_DOPPLER_STAGE_PIPELINES__; return isObj(p) ? p : null; }

function ensurePipelineModelHash(pipeline, label) {
  const raw = pipeline?.manifest?.modelHash;
  const hash = typeof raw === "string" ? raw : (typeof raw?.hex === "string" ? raw.hex : "");
  if (!hash) throw new Error(`${label}: Doppler pipeline manifest must include modelHash`);
}

// ---- Per-stage provider ensure functions ----

export async function ensureDopplerDiffusionBridgeProviderLoaded() {
  if (DOPPLER_DIFFUSION_BRIDGE_PROVIDER) return DOPPLER_DIFFUSION_BRIDGE_PROVIDER;
  const injected = getInjectedStageProviders();
  if (injected?.diffusionBridgeProvider?.infer) { DOPPLER_DIFFUSION_BRIDGE_PROVIDER = injected.diffusionBridgeProvider; return DOPPLER_DIFFUSION_BRIDGE_PROVIDER; }
  const pipelines = getInjectedStagePipelines();
  const bp = pipelines?.diffusionBridge || pipelines?.bridge;
  if (!bp) throw new Error("No Doppler bridge provider configured. Set window.__DREAM_STAGE_PROVIDERS__.diffusionBridgeProvider or window.__DREAM_DOPPLER_STAGE_PIPELINES__.diffusionBridge.");
  ensurePipelineModelHash(bp, "diffusionBridge");
  DOPPLER_DIFFUSION_BRIDGE_PROVIDER = createDopplerDiffusionBridgeProvider({ dopplerPipeline: bp });
  return DOPPLER_DIFFUSION_BRIDGE_PROVIDER;
}

export async function ensureDopplerSynthesisProviderLoaded() {
  if (DOPPLER_SYNTHESIS_PROVIDER) return DOPPLER_SYNTHESIS_PROVIDER;
  const injected = getInjectedStageProviders();
  if (injected?.synthesisProvider?.synthesize) { DOPPLER_SYNTHESIS_PROVIDER = injected.synthesisProvider; return DOPPLER_SYNTHESIS_PROVIDER; }
  const pipelines = getInjectedStagePipelines();
  const sp = pipelines?.synthesis;
  if (!sp) throw new Error("No Doppler synthesis provider configured. Set window.__DREAM_STAGE_PROVIDERS__.synthesisProvider or window.__DREAM_DOPPLER_STAGE_PIPELINES__.synthesis.");
  ensurePipelineModelHash(sp, "synthesis");
  DOPPLER_SYNTHESIS_PROVIDER = createDopplerSynthesisProvider({ dopplerPipeline: sp });
  return DOPPLER_SYNTHESIS_PROVIDER;
}

export async function ensureDopplerIntentPosteriorHeadProviderLoaded() {
  if (DOPPLER_INTENT_POSTERIOR_PROVIDER) return DOPPLER_INTENT_POSTERIOR_PROVIDER;
  const injected = getInjectedStageProviders();
  if (injected?.intentPosteriorHeadProvider?.infer) { DOPPLER_INTENT_POSTERIOR_PROVIDER = injected.intentPosteriorHeadProvider; return DOPPLER_INTENT_POSTERIOR_PROVIDER; }
  const pipelines = getInjectedStagePipelines();
  const ip = pipelines?.intentPosteriorHead || pipelines?.iph;
  if (!ip) throw new Error("No Doppler intent posterior provider configured. Set window.__DREAM_STAGE_PROVIDERS__.intentPosteriorHeadProvider or window.__DREAM_DOPPLER_STAGE_PIPELINES__.intentPosteriorHead.");
  ensurePipelineModelHash(ip, "intentPosteriorHead");
  DOPPLER_INTENT_POSTERIOR_PROVIDER = createDopplerIntentPosteriorHeadProvider({ dopplerPipeline: ip });
  return DOPPLER_INTENT_POSTERIOR_PROVIDER;
}

export async function ensureIntentPosteriorHeadProviderLoaded(resolveStageBackendFn, assertIphRolloutGatesFn) {
  const current = _getIPHP();
  if (current) return current;
  await assertIphRolloutGatesFn();
  const sb = resolveStageBackendFn();
  if (sb !== "doppler") throw new Error(`Dream runtime is diffusion-only and requires stage_backend=doppler (received "${sb}")`);
  try {
    const provider = await ensureDopplerIntentPosteriorHeadProviderLoaded();
    _setIPHP(provider);
    return provider;
  } catch (e) {
    throw new Error("Intent Posterior provider unavailable for stage_backend=doppler. Provide window.__DREAM_STAGE_PROVIDERS__.intentPosteriorHeadProvider, or window.__DREAM_DOPPLER_STAGE_PIPELINES__.intentPosteriorHead. Reason: " + (e?.message || String(e)));
  }
}

export async function ensureDiffusionBridgeProviderLoaded(resolveStageBackendFn) {
  const sb = resolveStageBackendFn();
  if (sb !== "doppler") throw new Error(`Dream runtime is diffusion-only and requires stage_backend=doppler (received "${sb}")`);
  try { return await ensureDopplerDiffusionBridgeProviderLoaded(); } catch (e) {
    throw new Error("Diffusion bridge provider unavailable for stage_backend=doppler. Provide window.__DREAM_STAGE_PROVIDERS__.diffusionBridgeProvider, or window.__DREAM_DOPPLER_STAGE_PIPELINES__.diffusionBridge. Reason: " + (e?.message || String(e)));
  }
}

export async function ensureSynthesisProviderLoaded(componentRegistry, resolveStageBackendFn) {
  if (!componentRegistry) throw new Error("ensureSynthesisProviderLoaded: componentRegistry required");
  const sb = resolveStageBackendFn();
  if (sb !== "doppler") throw new Error(`Dream runtime is diffusion-only and requires stage_backend=doppler (received "${sb}")`);
  try { return await ensureDopplerSynthesisProviderLoaded(); } catch (e) {
    throw new Error("Synthesis provider unavailable for stage_backend=doppler. Provide window.__DREAM_STAGE_PROVIDERS__.synthesisProvider, or window.__DREAM_DOPPLER_STAGE_PIPELINES__.synthesis. Reason: " + (e?.message || String(e)));
  }
}

// ---- Diffusion compose provider ----

export function getDiffusionComposeProvider() {
  if (DIFFUSION_COMPOSE_PROVIDER && typeof DIFFUSION_COMPOSE_PROVIDER.compose === "function") return DIFFUSION_COMPOSE_PROVIDER;
  const injected = globalThis.__DREAM_DIFFUSION_COMPOSE_PROVIDER__;
  if (injected && typeof injected.compose === "function") return injected;
  return null;
}

export function setDiffusionComposeProvider(provider) {
  if (provider != null && typeof provider.compose !== "function") throw new Error("setDiffusionComposeProvider: provider must expose compose(ctx)");
  DIFFUSION_COMPOSE_PROVIDER = provider;
  ENERGY_COMPOSE_REGISTRY = null;
}

export async function ensureDiffusionComposeProviderLoaded() {
  const provider = getDiffusionComposeProvider();
  if (provider) return provider;
  const injected = getInjectedStageProviders();
  if (injected?.compose?.compose) { setDiffusionComposeProvider(injected.compose); return injected.compose; }
  const pipelines = getInjectedStagePipelines();
  const cp = pipelines?.compose;
  if (cp) {
    ensurePipelineModelHash(cp, "compose");
    if (!DOPPLER_ENERGY_COMPOSE_PROVIDER) DOPPLER_ENERGY_COMPOSE_PROVIDER = createDopplerEnergyComposeProvider({ dopplerPipeline: cp });
    setDiffusionComposeProvider(DOPPLER_ENERGY_COMPOSE_PROVIDER);
    return DOPPLER_ENERGY_COMPOSE_PROVIDER;
  }
  throw new Error("No diffusion compose provider configured. Set window.__DREAM_STAGE_PROVIDERS__.compose or window.__DREAM_DOPPLER_STAGE_PIPELINES__.compose.");
}

// ---- Model URL probing ----

export async function resolveFirstReachableDopplerModelBaseUrl({ label, candidateBaseUrls = [] } = {}) {
  let modelBaseUrl = null;
  const probeResults = [];
  for (const cu of candidateBaseUrls) {
    const mu = `${cu}/manifest.json`;
    try { const p = await fetch(mu, { method: "GET" }); probeResults.push({ url: mu, status: p.status }); if (p.ok) { modelBaseUrl = cu; break; } }
    catch { probeResults.push({ url: mu, status: "network_error" }); }
  }
  if (!modelBaseUrl) throw new Error(`Auto-injected ${String(label || "stage")} Doppler model manifest not found. Tried: ${probeResults.map((r) => `${r.status} ${r.url}`).join(" | ")}`);
  return modelBaseUrl;
}

export function assertPipelineModelType(pipeline, { allowedTypes = [], label = "Doppler model", modelBaseUrl = "" } = {}) {
  const allowed = new Set((Array.isArray(allowedTypes) ? allowedTypes : []).map((v) => String(v || "").toLowerCase()));
  const mt = String(pipeline?.manifest?.modelType || "").toLowerCase();
  if (!allowed.has(mt)) throw new Error(`${label} at ${modelBaseUrl} must use one of [${Array.from(allowed.values()).join(", ")}] (got "${mt || "unknown"}")`);
}

// ---- Auto-injected pipeline loaders ----

export async function ensureAutoInjectedDiffusionBridgePipelineLoaded(modelUrl, ui, pushModelLoadEvent, createStageModelProgressHandler) {
  if (DOPPLER_DIFFUSION_BRIDGE_PIPELINE) return DOPPLER_DIFFUSION_BRIDGE_PIPELINE;
  const base = await resolveFirstReachableDopplerModelBaseUrl({ label: "bridge", candidateBaseUrls: [modelUrl] });
  pushModelLoadEvent({ scope: "bridge", stage: "loading", message: base, status: "start" });
  const p = await createWebDopplerPipelineFromModelUrl({ modelBaseUrl: base, verifyHashes: !!ui?.verifyModelHashes?.checked, onProgress: createStageModelProgressHandler("bridge") });
  assertPipelineModelType(p, { allowedTypes: ["energy_row_head", "energy-row-head", "d1-to2-bridge-diffusion", "dream_energy_head", "dream-energy-head"], label: "Auto-injected bridge Doppler model", modelBaseUrl: base });
  DOPPLER_DIFFUSION_BRIDGE_PIPELINE = p;
  pushModelLoadEvent({ scope: "bridge", stage: "ready", message: String(p?.manifest?.modelId || "d1-to2-bridge-diffusion-v0"), status: "done" });
  return p;
}

export async function ensureAutoInjectedIntentPosteriorHeadPipelineLoaded(modelUrl, runtimeConfigOverride, ui, pushModelLoadEvent, createStageModelProgressHandler) {
  if (DOPPLER_INTENT_POSTERIOR_PIPELINE) return DOPPLER_INTENT_POSTERIOR_PIPELINE;
  const base = await resolveFirstReachableDopplerModelBaseUrl({ label: "intent_posterior", candidateBaseUrls: [modelUrl] });
  pushModelLoadEvent({ scope: "intent_posterior", stage: "loading", message: base, status: "start" });
  const p = await createWebDopplerPipelineFromModelUrl({ modelBaseUrl: base, verifyHashes: !!ui?.verifyModelHashes?.checked, onProgress: createStageModelProgressHandler("intent_posterior"), runtimeConfigOverride });
  assertPipelineModelType(p, { allowedTypes: ["structured_json_head", "structured-json-head", "dream_structured", "dream-structured", "dream_intent_posterior_head", "dream-intent-posterior-head", "intent_posterior_head", "intent-posterior-head"], label: "Auto-injected intent posterior Doppler model", modelBaseUrl: base });
  DOPPLER_INTENT_POSTERIOR_PIPELINE = p;
  pushModelLoadEvent({ scope: "intent_posterior", stage: "ready", message: String(p?.manifest?.modelId || "intent-controls-diffusion-v0-neural"), status: "done" });
  return p;
}

export async function ensureAutoInjectedSynthesisPipelineLoaded(modelUrl, ui, pushModelLoadEvent, createStageModelProgressHandler) {
  if (DOPPLER_SYNTHESIS_PIPELINE) return DOPPLER_SYNTHESIS_PIPELINE;
  const base = await resolveFirstReachableDopplerModelBaseUrl({ label: "synthesis", candidateBaseUrls: [modelUrl] });
  pushModelLoadEvent({ scope: "synthesis", stage: "loading", message: base, status: "start" });
  const p = await createWebDopplerPipelineFromModelUrl({ modelBaseUrl: base, verifyHashes: !!ui?.verifyModelHashes?.checked, onProgress: createStageModelProgressHandler("synthesis") });
  assertPipelineModelType(p, { allowedTypes: ["energy_row_head", "energy-row-head", "synthesis-mixer-diffusion", "dream_energy_head", "dream-energy-head"], label: "Auto-injected synthesis Doppler model", modelBaseUrl: base });
  DOPPLER_SYNTHESIS_PIPELINE = p;
  pushModelLoadEvent({ scope: "synthesis", stage: "ready", message: String(p?.manifest?.modelId || "synthesis-mixer-diffusion-v0"), status: "done" });
  return p;
}

export async function ensureAutoInjectedEnergyComposePipelineLoaded(modelUrl, ui, pushModelLoadEvent, createStageModelProgressHandler) {
  if (DOPPLER_ENERGY_COMPOSE_PIPELINE) return DOPPLER_ENERGY_COMPOSE_PIPELINE;
  const base = await resolveFirstReachableDopplerModelBaseUrl({ label: "compose", candidateBaseUrls: [modelUrl] });
  pushModelLoadEvent({ scope: "compose", stage: "loading", message: base, status: "start" });
  const p = await createWebDopplerPipelineFromModelUrl({ modelBaseUrl: base, verifyHashes: !!ui?.verifyModelHashes?.checked, onProgress: createStageModelProgressHandler("compose") });
  assertPipelineModelType(p, { allowedTypes: ["energy_row_head", "energy-row-head", "ebrm-diffusion", "dream_energy_head", "dream-energy-head"], label: "Auto-injected compose Doppler model", modelBaseUrl: base });
  DOPPLER_ENERGY_COMPOSE_PIPELINE = p;
  pushModelLoadEvent({ scope: "compose", stage: "ready", message: String(p?.manifest?.modelId || "ebrm-diffusion-v0"), status: "done" });
  return p;
}

// ---- Cache resets and setters ----

export function resetDopplerStageProviderCaches() {
  DOPPLER_INTENT_POSTERIOR_PROVIDER = null; DOPPLER_DIFFUSION_BRIDGE_PROVIDER = null;
  DOPPLER_SYNTHESIS_PROVIDER = null; DOPPLER_ENERGY_COMPOSE_PROVIDER = null;
  DOPPLER_INTENT_POSTERIOR_PIPELINE = null; DOPPLER_DIFFUSION_BRIDGE_PIPELINE = null;
  DOPPLER_SYNTHESIS_PIPELINE = null; DOPPLER_ENERGY_COMPOSE_PIPELINE = null;
}

export function setStageProviders(providers) {
  if (providers != null && !isObj(providers)) throw new Error("setStageProviders: providers must be an object");
  globalThis.__DREAM_STAGE_PROVIDERS__ = providers || null;
  _setIPHP(null); resetDopplerStageProviderCaches(); setDiffusionComposeProvider(null);
}

export function setDopplerStagePipelines(pipelines) {
  if (pipelines != null && !isObj(pipelines)) throw new Error("setDopplerStagePipelines: pipelines must be an object");
  globalThis.__DREAM_DOPPLER_STAGE_PIPELINES__ = pipelines || null;
  _setIPHP(null); resetDopplerStageProviderCaches(); setDiffusionComposeProvider(null);
}

export function shouldAutoInjectStageProviders(allowAutoFn, resolveBackendFn) {
  if (!allowAutoFn()) return false;
  if (resolveBackendFn() !== "doppler") return false;
  if (getInjectedStageProviders()) return false;
  if (getInjectedStagePipelines()) return false;
  return true;
}

export async function ensureAutoInjectedStageProvidersLoaded({
  componentRegistry, state, ui, pushModelLoadEvent, createStageModelProgressHandler,
  setTopStatusLoading, setReadyStatusFromLoadedModels, waitForModelLoadsToSettle, shouldAutoInjectFn,
  modelUrls, INTENT_POSTERIOR_RUNTIME_CONFIG_OVERRIDE
} = {}) {
  if (!shouldAutoInjectFn()) return getInjectedStagePipelines();
  if (!componentRegistry) throw new Error("ensureAutoInjectedStageProvidersLoaded: componentRegistry required");
  if (state.modelLoading) await waitForModelLoadsToSettle();
  if (AUTO_INJECT_STAGE_PROVIDERS_PROMISE) return AUTO_INJECT_STAGE_PROVIDERS_PROMISE;
  AUTO_INJECT_STAGE_PROVIDERS_PROMISE = (async () => {
    state.stageModelLoading = true;
    try {
      if (ui.prefillStatus) ui.prefillStatus.textContent = "stage models: loading";
      if (state.runInFlight) setTopStatusLoading("stage models", "loading");
      pushModelLoadEvent({ scope: "stage_models", stage: "loading", message: "auto-injecting bridge, synthesis, compose", status: "start" });
      const bridgeP = await ensureAutoInjectedDiffusionBridgePipelineLoaded(modelUrls.diffusionBridge, ui, pushModelLoadEvent, createStageModelProgressHandler);
      const synthP = await ensureAutoInjectedSynthesisPipelineLoaded(modelUrls.synthesisMixer, ui, pushModelLoadEvent, createStageModelProgressHandler);
      const compP = await ensureAutoInjectedEnergyComposePipelineLoaded(modelUrls.energyCompose, ui, pushModelLoadEvent, createStageModelProgressHandler);
      setDopplerStagePipelines({ diffusionBridge: bridgeP, synthesis: synthP, compose: compP });
      if (ui.prefillStatus) ui.prefillStatus.textContent = "stage models: ready";
      if (state.runInFlight) ui.status.textContent = "stage models ready; continuing run\u2026";
      else setReadyStatusFromLoadedModels();
      pushModelLoadEvent({ scope: "stage_models", stage: "ready", status: "done" });
      return getInjectedStagePipelines();
    } catch (e) {
      if (ui.prefillStatus) ui.prefillStatus.textContent = "stage models: error";
      pushModelLoadEvent({ scope: "stage_models", stage: "error", message: e?.message || String(e), status: "error" });
      AUTO_INJECT_STAGE_PROVIDERS_PROMISE = null;
      throw e;
    } finally { state.stageModelLoading = false; }
  })();
  return AUTO_INJECT_STAGE_PROVIDERS_PROMISE;
}

// ---- Compose registry ----

export function createAppEnergyComposeRegistry(resolveStageBackendFn) {
  return createEnergyComposeRegistry({
    backends: {
      heuristic: {
        label: "heuristic (compose-from-priors)",
        async compose(ctx) {
          return composeFromPriors({ intentText: ctx.intentText, nowIso: ctx.nowIso, origin: ctx.origin, policy: ctx.policy, priors: cloneJSON(ctx.priors), componentRegistry: ctx.componentRegistry, intentControls: ctx.intentControls || null, synthesis: ctx.synthesis || null, maxNodes: 8 });
        }
      },
      energy_diffusion: {
        label: "trained diffusion EBRM",
        async compose(ctx) {
          if (resolveStageBackendFn() !== "doppler") throw new Error("energy_diffusion requires stage_backend=doppler with a configured diffusion compose provider");
          const provider = await ensureDiffusionComposeProviderLoaded();
          return provider.compose({ intentText: ctx.intentText, nowIso: ctx.nowIso, origin: ctx.origin, policy: ctx.policy, priors: cloneJSON(ctx.priors), componentRegistry: ctx.componentRegistry, intentControls: ctx.intentControls || null, intentPosterior: ctx.intentPosterior || null, synthesis: ctx.synthesis || null });
        }
      }
    }
  });
}

export async function composeForEngine({ engineId = "energy_diffusion", resolveStageBackendFn, ...ctx } = {}) {
  if (!ENERGY_COMPOSE_REGISTRY) ENERGY_COMPOSE_REGISTRY = createAppEnergyComposeRegistry(resolveStageBackendFn);
  return ENERGY_COMPOSE_REGISTRY.compose({ engineId, ...ctx });
}

// ---- Label helpers ----

export function resolvedIntentPosteriorModelReadyLabel() {
  const id = String(DOPPLER_INTENT_POSTERIOR_PIPELINE?.manifest?.modelId || DOPPLER_INTENT_POSTERIOR_PIPELINE?.model?.modelId || "").trim();
  if (id === "intent-controls-diffusion-v0-neural") {
    return `${id} (demoted: shards unavailable)`;
  }
  // The active runtime intent posterior is the TaskContract projector v1.
  // Defaulting the UI label to the demoted Doppler manifest would be a lie.
  return id || "intent-controls-task-contract-projector-v1";
}
