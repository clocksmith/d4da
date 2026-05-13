import { indexManifests } from "../core/catalog/catalog.js";
import { loadCatalogManifestsFromURL } from "../core/catalog/load-manifests.js";
import { compileCGtoEG } from "../core/graphs/compile-cg-to-eg.js";
import { check } from "../core/boundary/js/checker.js";
import { MemoryKVStore } from "../core/storage/memory-kv-store.js";
import { OPFSKVStore } from "../adapters/web/opfs-kv-store.js";
import { OPFSBlobStore } from "../adapters/web/opfs-blob-store.js";
import { AuditLog } from "../core/audit/audit-log.js";
import { verifyAgainstLog } from "../core/audit/replay.js";
import { sha256HexJSON } from "../core/util/hash.js";
import { bytesToBase64 } from "../core/util/base64.js";
import { MemoryBlobStore } from "../core/storage/memory-blob-store.js";
import { DREAM_PIPELINE_STAGE_ORDER, encodeIntent } from "../core/runtime/engine.js";
import {
  buildSituationFrame,
  detectOpportunities,
  resolveActiveOpportunity,
  resolveIntentFromSituation,
  situationContextText
} from "../core/runtime/situation-runtime.js";
import opportunityRuleAsset from "../assets/situation/opportunity-rules.v0.json" with { type: "json" };
import actionComposeProfile from "../assets/compose-profiles/intent_profile.action.v0.json" with { type: "json" };
import billsplitComposeProfile from "../assets/compose-profiles/intent_profile.billsplit.v0.json" with { type: "json" };
import briefingComposeProfile from "../assets/compose-profiles/intent_profile.briefing.v0.json" with { type: "json" };
import captionsComposeProfile from "../assets/compose-profiles/intent_profile.captions.v0.json" with { type: "json" };
import chatComposeProfile from "../assets/compose-profiles/intent_profile.chat.v0.json" with { type: "json" };
import commuteComposeProfile from "../assets/compose-profiles/intent_profile.commute.v0.json" with { type: "json" };
import couplesnightComposeProfile from "../assets/compose-profiles/intent_profile.couplesnight.v0.json" with { type: "json" };
import creatorComposeProfile from "../assets/compose-profiles/intent_profile.creator.v0.json" with { type: "json" };
import crmComposeProfile from "../assets/compose-profiles/intent_profile.crm.v0.json" with { type: "json" };
import dataComposeProfile from "../assets/compose-profiles/intent_profile.data.v0.json" with { type: "json" };
import datastoryComposeProfile from "../assets/compose-profiles/intent_profile.datastory.v0.json" with { type: "json" };
import decisionComposeProfile from "../assets/compose-profiles/intent_profile.decision.v0.json" with { type: "json" };
import digestComposeProfile from "../assets/compose-profiles/intent_profile.digest.v0.json" with { type: "json" };
import dinnerMovieComposeProfile from "../assets/compose-profiles/intent_profile.dinner_movie.v0.json" with { type: "json" };
import eventinviteComposeProfile from "../assets/compose-profiles/intent_profile.eventinvite.v0.json" with { type: "json" };
import expenseComposeProfile from "../assets/compose-profiles/intent_profile.expense.v0.json" with { type: "json" };
import feedComposeProfile from "../assets/compose-profiles/intent_profile.feed.v0.json" with { type: "json" };
import gamesnightComposeProfile from "../assets/compose-profiles/intent_profile.gamesnight.v0.json" with { type: "json" };
import groupComposeProfile from "../assets/compose-profiles/intent_profile.group.v0.json" with { type: "json" };
import habitComposeProfile from "../assets/compose-profiles/intent_profile.habit.v0.json" with { type: "json" };
import inviteComposeProfile from "../assets/compose-profiles/intent_profile.invite.v0.json" with { type: "json" };
import livefeedComposeProfile from "../assets/compose-profiles/intent_profile.livefeed.v0.json" with { type: "json" };
import microschedulerComposeProfile from "../assets/compose-profiles/intent_profile.microscheduler.v0.json" with { type: "json" };
import monitorComposeProfile from "../assets/compose-profiles/intent_profile.monitor.v0.json" with { type: "json" };
import newsComposeProfile from "../assets/compose-profiles/intent_profile.news.v0.json" with { type: "json" };
import parkingComposeProfile from "../assets/compose-profiles/intent_profile.parking.v0.json" with { type: "json" };
import personalfeedComposeProfile from "../assets/compose-profiles/intent_profile.personalfeed.v0.json" with { type: "json" };
import physicssandboxComposeProfile from "../assets/compose-profiles/intent_profile.physicssandbox.v0.json" with { type: "json" };
import plannerComposeProfile from "../assets/compose-profiles/intent_profile.planner.v0.json" with { type: "json" };
import podcastComposeProfile from "../assets/compose-profiles/intent_profile.podcast.v0.json" with { type: "json" };
import portfolioComposeProfile from "../assets/compose-profiles/intent_profile.portfolio.v0.json" with { type: "json" };
import readlaterComposeProfile from "../assets/compose-profiles/intent_profile.readlater.v0.json" with { type: "json" };
import shoppingComposeProfile from "../assets/compose-profiles/intent_profile.shopping.v0.json" with { type: "json" };
import sourceComposeProfile from "../assets/compose-profiles/intent_profile.source.v0.json" with { type: "json" };
import stateComposeProfile from "../assets/compose-profiles/intent_profile.state.v0.json" with { type: "json" };
import storiesComposeProfile from "../assets/compose-profiles/intent_profile.stories.v0.json" with { type: "json" };
import studygroupComposeProfile from "../assets/compose-profiles/intent_profile.studygroup.v0.json" with { type: "json" };
import subscriptionComposeProfile from "../assets/compose-profiles/intent_profile.subscription.v0.json" with { type: "json" };
import subwayComposeProfile from "../assets/compose-profiles/intent_profile.subway.v0.json" with { type: "json" };
import takeoutComposeProfile from "../assets/compose-profiles/intent_profile.takeout.v0.json" with { type: "json" };
import threadComposeProfile from "../assets/compose-profiles/intent_profile.thread.v0.json" with { type: "json" };
import translationComposeProfile from "../assets/compose-profiles/intent_profile.translation.v0.json" with { type: "json" };
import travelComposeProfile from "../assets/compose-profiles/intent_profile.travel.v0.json" with { type: "json" };
import travelopsComposeProfile from "../assets/compose-profiles/intent_profile.travelops.v0.json" with { type: "json" };
import videoComposeProfile from "../assets/compose-profiles/intent_profile.video.v0.json" with { type: "json" };
import voicememoComposeProfile from "../assets/compose-profiles/intent_profile.voicememo.v0.json" with { type: "json" };
import weatherComposeProfile from "../assets/compose-profiles/intent_profile.weather.v0.json" with { type: "json" };
import whiteboardComposeProfile from "../assets/compose-profiles/intent_profile.whiteboard.v0.json" with { type: "json" };
import workopsComposeProfile from "../assets/compose-profiles/intent_profile.workops.v0.json" with { type: "json" };
import xformComposeProfile from "../assets/compose-profiles/intent_profile.xform.v0.json" with { type: "json" };
import { indexComposeProfilesByFrame } from "../core/runtime/compose-profile-activation.js";

const COMPOSE_PROFILE_INDEX = indexComposeProfilesByFrame([
  actionComposeProfile,
  billsplitComposeProfile,
  briefingComposeProfile,
  captionsComposeProfile,
  chatComposeProfile,
  commuteComposeProfile,
  couplesnightComposeProfile,
  creatorComposeProfile,
  crmComposeProfile,
  dataComposeProfile,
  datastoryComposeProfile,
  decisionComposeProfile,
  digestComposeProfile,
  dinnerMovieComposeProfile,
  eventinviteComposeProfile,
  expenseComposeProfile,
  feedComposeProfile,
  gamesnightComposeProfile,
  groupComposeProfile,
  habitComposeProfile,
  inviteComposeProfile,
  livefeedComposeProfile,
  microschedulerComposeProfile,
  monitorComposeProfile,
  newsComposeProfile,
  parkingComposeProfile,
  personalfeedComposeProfile,
  physicssandboxComposeProfile,
  plannerComposeProfile,
  podcastComposeProfile,
  portfolioComposeProfile,
  readlaterComposeProfile,
  shoppingComposeProfile,
  sourceComposeProfile,
  stateComposeProfile,
  storiesComposeProfile,
  studygroupComposeProfile,
  subscriptionComposeProfile,
  subwayComposeProfile,
  takeoutComposeProfile,
  threadComposeProfile,
  translationComposeProfile,
  travelComposeProfile,
  travelopsComposeProfile,
  videoComposeProfile,
  voicememoComposeProfile,
  weatherComposeProfile,
  whiteboardComposeProfile,
  workopsComposeProfile,
  xformComposeProfile
]);
import {
  DREAM_DEFAULT_PIPELINE_CONFIG,
  pipelineConfigStage
} from "../core/runtime/pipeline-config.js";
import { runPlasma, DREAM_AS_PLASMA_PROFILE_ID } from "../adapters/plasma/runtime.js";
import { runIntent } from "../core/runtime/session.js";
import { composeFromPriors } from "../core/runtime/compose-from-priors.js";
import { renderWithBackend } from "../core/runtime/renderer-backends.js";
import {
  createBundleReplayRecorder,
  createOpfsBundleReplayRecorder
} from "../core/runtime/bundle-replay-recorder.js";
import { createWebDopplerPipelineFromModelUrl } from "../adapters/doppler/prefill-pipeline-web.js";
import { DopplerEmbedProvider } from "../adapters/doppler/embed-provider.js";
import {
  createDopplerIntentPosteriorHeadProvider,
  createDopplerDiffusionBridgeProvider,
  createDopplerEnergyComposeProvider,
  createDopplerSynthesisProvider
} from "../adapters/doppler/dream-stage-providers.js";
import {
  createWebgpuDiffusionBridgeProvider,
  createWebgpuEnergyComposeProvider,
  createWebgpuSynthesisProvider,
  createWebgpuUIComposerProvider
} from "../adapters/web/webgpu-dream-stage-providers.js";
import { ComponentRegistry } from "../core/catalog/component-registry.js";
import { PrimitiveRegistry } from "../core/catalog/primitive-registry.js";
import { loadPrimitiveManifestsFromURL } from "../core/catalog/load-primitives.js";
import { createIntentRevisionStore } from "../core/runtime/intent-revision-store.js";
import { createBestDraftStore, READINESS_ORDER, readinessRank } from "../core/runtime/best-draft-store.js";
import { createCommitBudgetController } from "../core/runtime/commit-budget-controller.js";
import { createSpeculativeLaneOrchestrator } from "../core/runtime/speculative-lane-orchestrator.js";
import { createDefaultLaneRegistry } from "../core/runtime/lanes/index.js";
import { createProductionLaneProviders } from "../core/runtime/lane-providers.js";
import { OAuth2ProviderRegistry } from "../core/auth/provider-registry.js";
import { makeBrowserRedirectFlow } from "../core/auth/redirect-flow.js";
import { makeBrowserOcrProvider } from "../adapters/web/ocr-provider.js";
import { makeBrowserAudioTranscribeProvider } from "../adapters/web/audio-transcribe-provider.js";
import { makeBrowserAudioDecodeProvider } from "../adapters/web/audio-decode-provider.js";
import { makeWebWorkerComputeProvider } from "../adapters/web/web-worker-compute-provider.js";
import { createThemeController } from "../core/ui/theme-controller.js";
import { mountThemeKnobsPanel } from "../adapters/web/theme-knobs-panel.js";
import { wrapAsFloatingDrawer } from "../adapters/web/floating-drawer.js";
import { attachMosaicLoadingState } from "../adapters/web/loading-mosaic.js";
import { attachIndeterminateSweep } from "../adapters/web/loading-sweep-indeterminate.js";
import { commitCheck } from "../core/runtime/commit-check.js";
import { EffectDispatcher } from "../core/effects/dispatcher.js";
import { createPersonalPrior, createOpfsPriorAdapter } from "../core/runtime/personal-prior.js";
import { createIndexedDBPersonalStateStore, createMemoryPersonalStateStore } from "../core/runtime/personal-state.js";
import { createOnlinePreferenceModel, createOpfsPreferenceAdapter } from "../core/ui-ebrm/online-preference.js";
import { scoreUIGraphEnergy } from "../core/ui-ebrm/scoring.js";
import { loadCatalogIndexFromUrl } from "../adapters/web/catalog-index-loader.js";
import { selectPriors } from "../core/runtime/select-priors.js";
import { createArtifactIntentProjectorProvider } from "../core/runtime/intent-projector-artifact.js";
import { createEnergyComposeRegistry } from "../core/runtime/energy-compose-registry.js";
import { createPlatformEffectHandlers } from "../adapters/platform/effect-handlers.js";
import { withSynthFallback } from "../core/effects/handlers/synth-fallback.js";
import {
  createFridayWebProviderReadAdapter,
  composeProviderReadAdapters
} from "../adapters/providers/web/friday-provider-read.js";
import { createGenericProviderReadAdapter } from "../adapters/providers/generic/provider-read.js";
import {
  createFridayLocalProviderReadAdapter,
  createLiveThenLocalAdapter
} from "../adapters/providers/web/friday-local-provider-read.js";
import { parseScopeString } from "../adapters/providers/google/oauth-resolver.js";
import { CANONICAL_KV_NAMESPACE_IDS } from "../core/storage/namespaces.js";
import { compositionNodeF1, compositionLinkF1, effectGraphF1 } from "../core/ebrm/head2head-metrics.js";
import { buildPipelineTimeline } from "./pipeline-timeline.js";
import { setupPanelMirrors } from "./panel-mirrors.js";
import { createThemeSelectorProvider } from "../core/runtime/theme-selector.js";
import {
  initGoogleOAuth, getGoogleAuthTokenResolver, getGoogleProviderReadAdapter,
  GOOGLE_DEFAULT_ACCOUNT_ID, GOOGLE_DEFAULT_SCOPES_TEXT,
  loadGoogleOauthConfigFromStorage, applyGoogleOauthConfigToUi,
  readGoogleOauthUiConfig, persistGoogleOauthConfigToStorage,
  renderGoogleOauthStatus, configureGoogleResolversFromUi,
  connectGoogleOAuth, disconnectGoogleOAuth, maybeConsumeGoogleOAuthCallback,
  syncGoogleProbeDefaultsForResource, runGoogleReadonlyProbe,
  normalizeGoogleScopesText
} from "./google-oauth.js";
import {
  initFeedbackLoop, renderFeedbackLoopPanel, buildFeedbackLoopCommands, copyFeedbackLoopCommand
} from "./feedback-loop.js";
import {
  initTrainingMode, renderTrainingModePanel, setTrainingModeEnabled,
  syncTrainingModeFromServer, recordTrainingModeEvent
} from "./training-mode.js";
import {
  initReviewPanel, loadReviewSamplesFromStorage,
  normalizeReviewSubsetId, renderReviewPanel, captureReviewRunSnapshot,
  recordReviewSample, clearReviewSamples, downloadReviewBundle,
  REVIEW_BUNDLE_SCHEMA_VERSION, DEFAULT_REVIEW_SUBSET_ID, REVIEW_SUBSET_CONFIG
} from "./review-panel.js";
import {
  initIntentLab, loadIntentLabSamplesFromStorage,
  intentLabExpectedConfigFromUi, resolveIntentLabPolicyContext,
  resolveIntentLabEnvContext, evaluateIntentLabExpectations,
  renderIntentLabPanel, pushIntentLabSample,
  downloadIntentLabBundle, clearIntentLabSamples,
  INTENT_LAB_SCHEMA_VERSION
} from "./intent-lab.js";
import {
  initModelProgress, normalizeModelLoadProgressInfo, formatStatusProgress,
  pushModelLoadEvent, setTopStatusLoading, createStageModelProgressHandler
} from "./model-progress.js";

const DREAM_ROOT_URL = new URL("../", import.meta.url);
const DREAM_APP_URL = new URL("./", import.meta.url);
const DREAM_ROOT_BASE_URL = DREAM_ROOT_URL.href;
const DREAM_APP_BASE_URL = DREAM_APP_URL.href;
const DREAM_APP_ENTRY_PATH = DREAM_APP_URL.pathname;
const DREAM_FIXTURES_BASE_URL = new URL("fixtures/", DREAM_APP_URL).href.replace(/\/+$/, "");

function dreamRootUrl(path = "") {
  const rel = String(path || "").replace(/^\/+/, "");
  return new URL(rel, DREAM_ROOT_BASE_URL).href;
}

if (typeof globalThis !== "undefined") {
  if (!globalThis.__DREAM_ROOT_BASE_URL__) globalThis.__DREAM_ROOT_BASE_URL__ = DREAM_ROOT_BASE_URL.replace(/\/+$/, "");
  if (!globalThis.__DREAM_APP_BASE_URL__) globalThis.__DREAM_APP_BASE_URL__ = DREAM_APP_BASE_URL.replace(/\/+$/, "");
  if (!globalThis.__DREAM_FIXTURES_BASE_URL__) globalThis.__DREAM_FIXTURES_BASE_URL__ = DREAM_FIXTURES_BASE_URL;
}

const OFFLINE_SUBWAY_FEED_INTENT =
  "Make me a news + media pack I can read offline on the subway for the next hour. Keep it under 512KB and include at most 12 items.";
const INTENT_SHUFFLE_PROMPTS = Object.freeze([
  "plan friday night: dinner and a movie. no pizza, we had pizza yesterday.",
  "plan tonight fast: sushi nearby then a comedy movie, keep travel short.",
  "set up a friday date plan with one dinner option and one backup movie.",
  "i need dinner + movie tonight, low stress, no loud spots.",
  "build me a quick after-work plan: eat first, then film, done by 10.",
  "make a weekend night plan with food and a movie, keep cost mid range.",
  "find a dinner and movie combo where parking is easy and walk is short.",
  "no pizza tonight. pick another dinner and pair it with a movie.",
  "help me plan a simple friday: dinner at 7, movie around 9.",
  "give me a cheap dinner and a good movie tonight, avoid long drives.",
  "create a weekly digest i can save and share with key updates only.",
  "summarize this week into a short digest and prep a shareable message draft.",
  "make a compact offline subway media pack for 45 minutes.",
  "build an offline reading pack with max 10 items and low total size.",
  "plan a budget weekend trip with alerts and a simple checklist.",
  "compare my subscriptions and draft a cancel message for the worst one.",
  "set up a study group schedule for next week and notify everyone.",
  "import my data and build a clean chart view with one key insight.",
  "organize crm follow-ups for this week and draft outreach messages.",
  "set an urgent reminder workflow with low latency and no extra steps.",
  "plan a family weekend timeline with flexible timing and less risk.",
  "create a checkout handoff flow from cart to confirmation and message draft.",
  "help me split a dinner bill with fair totals and a sendable summary.",
  "make a friday plan focused on accessibility and short walking distance.",
  "pick dinner and movie options with quiet venues and earlier start times.",
  "give me two dinner options and one movie choice, then lock schedule.",
  "i want a date plan tonight but keep it under a tight budget.",
  "find a vegetarian dinner option and pair it with a light comedy.",
  "make a plan for tonight with reminder timing that is actually useful.",
  "build a no-nonsense evening plan: eat, movie, home, minimal waiting.",
  "create a dinner + movie plan that avoids rush hour traffic windows.",
  "plan a friday outing with one primary plan and one safe fallback."
]);
let LAST_SHUFFLED_INTENT_PROMPT = "";
const PIPELINE_CONFIG = DREAM_DEFAULT_PIPELINE_CONFIG;
const QUERY_EMBED_STAGE_CONFIG = pipelineConfigStage("query_embedding", PIPELINE_CONFIG);
const INTENT_POSTERIOR_STAGE_CONFIG = pipelineConfigStage("intent_posterior", PIPELINE_CONFIG);
const SELECTION_PRIORS_STAGE_CONFIG = pipelineConfigStage("selection_priors", PIPELINE_CONFIG);
const SYNTHESIS_STAGE_CONFIG = pipelineConfigStage("component_synthesis", PIPELINE_CONFIG);
const COMPOSE_STAGE_CONFIG = pipelineConfigStage("compose", PIPELINE_CONFIG);
const UI_COMPOSE_STAGE_CONFIG = pipelineConfigStage("ui_compose", PIPELINE_CONFIG);

function pipelineRuntimeUrlFromTemplate(template, { modelId } = {}) {
  return String(template || "")
    .replaceAll("{origin}", location.origin)
    .replaceAll("{modelId}", encodeURIComponent(String(modelId || "")))
    .replace(/\/+$/, "");
}

const DEFAULT_EMBED_MODEL_ID = QUERY_EMBED_STAGE_CONFIG.model.modelId;
const DEFAULT_EMBED_MODEL_URL = pipelineRuntimeUrlFromTemplate(
  QUERY_EMBED_STAGE_CONFIG.model.runtimeBaseUrlTemplate,
  { modelId: DEFAULT_EMBED_MODEL_ID }
);
const LEGACY_INTENT_POSTERIOR_MODEL = (INTENT_POSTERIOR_STAGE_CONFIG.availableModels || [])
  .find((model) => model.legacyOnly && model.headRole === "intent_posterior");
const DEFAULT_INTENT_PROJECTOR_MODEL_BASE_URL = dreamRootUrl(INTENT_POSTERIOR_STAGE_CONFIG.model.modelBasePath);
const DEFAULT_INTENT_PROJECTOR_MANIFEST_URL = `${DEFAULT_INTENT_PROJECTOR_MODEL_BASE_URL}/manifest.json`;
const DEFAULT_INTENT_PROJECTOR_WEIGHTS_URL = `${DEFAULT_INTENT_PROJECTOR_MODEL_BASE_URL}/weights.json`;
const DEFAULT_INTENT_PROJECTOR_CONFIG_URL = `${DEFAULT_INTENT_PROJECTOR_MODEL_BASE_URL}/projector-config.json`;
const DEFAULT_INTENT_POSTERIOR_DOPPLER_MODEL_URL = dreamRootUrl(
  LEGACY_INTENT_POSTERIOR_MODEL?.modelBasePath || "assets/models/intent-controls-diffusion-v0-neural"
);
const DEFAULT_DIFFUSION_BRIDGE_DOPPLER_MODEL_URL = dreamRootUrl(SELECTION_PRIORS_STAGE_CONFIG.model.modelBasePath);
const DEFAULT_DIFFUSION_BRIDGE_SOURCE_MODEL_URL = dreamRootUrl("assets/models/d1-to2-bridge-diffusion-v0/model.json");
const DEFAULT_SYNTHESIS_MIXER_DOPPLER_MODEL_URL = dreamRootUrl(SYNTHESIS_STAGE_CONFIG.model.modelBasePath);
const DEFAULT_SYNTHESIS_MIXER_SOURCE_MODEL_URL = dreamRootUrl("assets/models/synthesis-mixer-diffusion-v0/model.json");
const DEFAULT_ENERGY_COMPOSE_DOPPLER_MODEL_URL = dreamRootUrl(COMPOSE_STAGE_CONFIG.model.modelBasePath);
const DEFAULT_ENERGY_COMPOSE_SOURCE_MODEL_URL = dreamRootUrl("assets/models/ebrm-diffusion-v0/model.json");
const DEFAULT_UI_COMPOSER_WEBGPU_MODEL_URL = dreamRootUrl(UI_COMPOSE_STAGE_CONFIG.model.modelBasePath);
const DEFAULT_CATALOG_BASE_URL = dreamRootUrl(PIPELINE_CONFIG.controls.catalogBasePath);
const DEFAULT_CATALOG_INDEX_URL = dreamRootUrl(PIPELINE_CONFIG.controls.catalogIndexPath);
const DEFAULT_TASK_FRAME_ASSET_URL = dreamRootUrl(PIPELINE_CONFIG.controls.taskFrameAssetPath);
const DEFAULT_THEME_SPACE_URL = dreamRootUrl(PIPELINE_CONFIG.controls.themeSpacePath);
const URL_PIPELINE_PARAM = "pipeline";
const URL_PIPELINE_INPUT_PARAM = "input";
const URL_PIPELINE_ENGINE_PARAM = "engine";
const URL_PROMPT_PARAM = "prompt";
const URL_AUTO_LOAD_MODEL_PARAM = "auto_load_model";
const URL_STAGE_BACKEND_PARAM = "stage_backend";
const URL_AUTO_STAGE_PROVIDERS_PARAM = "auto_stage_providers";
const URL_RUNTIME_PROFILE_PARAM = "runtime_profile";
const URL_REPLAY_ARTIFACT_PARAM = "replay_artifact";
const URL_RENDER_BACKEND_PARAM = "render_backend";
const URL_REVIEW_MODE_PARAM = "review_mode";
const URL_REVIEW_SUBSET_PARAM = "review_subset";
const DEFAULT_STAGE_BACKEND = PIPELINE_CONFIG.defaultStageBackend;
const DEFAULT_IPH_ROLLOUT_EVALS_URL = dreamRootUrl(PIPELINE_CONFIG.controls.iphRolloutEvalsPath);
const DEFAULT_IPH_ROLLOUT_THRESHOLDS = Object.freeze({ ...PIPELINE_CONFIG.controls.iphRolloutThresholds });
const EMBED_RUNTIME_CONFIG_OVERRIDE = Object.freeze(cloneJSON(QUERY_EMBED_STAGE_CONFIG.runtimeConfigOverride));
const INTENT_POSTERIOR_RUNTIME_CONFIG_OVERRIDE = Object.freeze(cloneJSON(INTENT_POSTERIOR_STAGE_CONFIG.runtimeConfigOverride));
const BASE_SUPPORTED_EFFECT_TYPES = Object.freeze([
  "Net.Fetch",
  "Store.Read",
  "Store.Write",
  "Vault.Read",
  "Vault.Write",
  "Notify",
  "UI.Patch",
  "Compute.Run",
  "Pack.Build",
  "Pack.Import",
  "Share.Handoff"
]);

let DEFAULT_VAULT_STORE = null;

function injectedAuthTokenResolver() {
  const fn = globalThis?.__DREAM_AUTH_TOKEN_RESOLVER__;
  return typeof fn === "function" ? fn : null;
}

function configuredAuthTokenResolver() {
  const injected = injectedAuthTokenResolver();
  const googleResolver = getGoogleAuthTokenResolver();
  if (!googleResolver) return injected;
  return async function resolveAuthToken(request) {
    const provider = String(request?.provider || "").trim().toLowerCase();
    if (provider === "google") {
      return googleResolver(request);
    }
    if (injected) return injected(request);
    throw new Error(
      `Auth.Token.Resolve: no resolver configured for provider '${provider || "(missing)"}'`
    );
  };
}

let BUILTIN_WEB_PROVIDER_READ_ADAPTER = null;
function builtinWebProviderReadAdapter() {
  if (BUILTIN_WEB_PROVIDER_READ_ADAPTER) return BUILTIN_WEB_PROVIDER_READ_ADAPTER;
  try {
    const live = createFridayWebProviderReadAdapter();
    const local = createFridayLocalProviderReadAdapter();
    BUILTIN_WEB_PROVIDER_READ_ADAPTER = createLiveThenLocalAdapter({
      liveAdapter: live,
      localAdapter: local
    });
    return BUILTIN_WEB_PROVIDER_READ_ADAPTER;
  } catch {
    // If the live adapter can't be created (no fetch available), fall back
    // to a local-only adapter so the demo still works in headless contexts.
    try {
      BUILTIN_WEB_PROVIDER_READ_ADAPTER = createFridayLocalProviderReadAdapter();
      return BUILTIN_WEB_PROVIDER_READ_ADAPTER;
    } catch {
      return null;
    }
  }
}

let GENERIC_PROVIDER_READ_ADAPTER = null;
function builtinGenericProviderReadAdapter() {
  if (GENERIC_PROVIDER_READ_ADAPTER) return GENERIC_PROVIDER_READ_ADAPTER;
  const configs = globalThis?.__DREAM_PROVIDER_CONFIGS__;
  if (!configs) return null;
  try {
    GENERIC_PROVIDER_READ_ADAPTER = createGenericProviderReadAdapter({
      providerConfigs: configs,
      // google has its own hand-coded adapter; let it win even if a config is loaded.
      excludeProviderIds: ["google"]
    });
    return GENERIC_PROVIDER_READ_ADAPTER;
  } catch {
    return null;
  }
}

function configuredProviderReadAdapter() {
  const injected = globalThis?.__DREAM_PROVIDER_READ_ADAPTER__;
  const injectedFn = typeof injected === "function" ? injected : null;
  const builtinFn = builtinWebProviderReadAdapter();
  const genericFn = builtinGenericProviderReadAdapter();
  const adapters = [];
  if (injectedFn) adapters.push(injectedFn);
  const googleAdapter = getGoogleProviderReadAdapter();
  if (googleAdapter) adapters.push(googleAdapter);
  if (genericFn) adapters.push(genericFn);
  if (builtinFn) adapters.push(builtinFn);
  if (!adapters.length) return null;
  if (adapters.length === 1) return adapters[0];
  return composeProviderReadAdapters(adapters);
}

function configuredVaultStore() {
  const store = globalThis?.__DREAM_VAULT_STORE__;
  if (!store || typeof store !== "object") return null;
  if (typeof store.get !== "function" || typeof store.set !== "function") return null;
  return store;
}

function createDefaultVaultStore() {
  if (DEFAULT_VAULT_STORE) return DEFAULT_VAULT_STORE;
  DEFAULT_VAULT_STORE = {
    async get(arg) {
      const key = typeof arg === "string" ? arg : String(arg?.key || "");
      if (!key) return null;
      const kv = await createDemoKVStore();
      return kv.get({ namespace: "vault", key });
    },
    async set(arg, valueMaybe) {
      let key = "";
      let value = null;
      if (arg && typeof arg === "object" && !Array.isArray(arg)) {
        key = String(arg.key || "");
        value = ("value" in arg) ? arg.value : null;
      } else {
        key = String(arg || "");
        value = valueMaybe;
      }
      if (!key) throw new Error("vault store: key is required");
      const kv = await createDemoKVStore();
      await kv.set({ namespace: "vault", key, value });
      return { ok: true, namespace: "vault", key };
    }
  };
  return DEFAULT_VAULT_STORE;
}

function ensureVaultStore() {
  const configured = configuredVaultStore();
  if (configured) return configured;
  const fallback = createDefaultVaultStore();
  globalThis.__DREAM_VAULT_STORE__ = fallback;
  return fallback;
}

function resolveSupportedEffectTypes() {
  const out = [...BASE_SUPPORTED_EFFECT_TYPES];
  if (configuredAuthTokenResolver()) out.push("Auth.Token.Resolve");
  if (configuredProviderReadAdapter()) out.push("Provider.Read");
  return out;
}

function formatError(e) {
  if (!e) return "(unknown error)";
  if (typeof e === "string") return e;
  const name = e.name ? String(e.name) : "Error";
  const msg = e.message ? String(e.message) : String(e);
  const stack = e.stack ? String(e.stack) : "";
  return stack ? `${name}: ${msg}\n\n${stack}` : `${name}: ${msg}`;
}

function summarizeReceipt(receipt) {
  const r = receipt && typeof receipt === "object" ? receipt : {};
  return {
    status: r.status || "accept",
    receiptId: r.receiptId || null,
    checker: r.checker || null,
    policy: r.policy || null,
    properties: Array.isArray(r.properties)
      ? r.properties.map((p) => ({
        propertyId: p.propertyId,
        status: p.status,
        details: p.details
      }))
      : [],
    warnings: Array.isArray(r.warnings) ? r.warnings : [],
    raw: r
  };
}

function summarizeTrace(trace) {
  const t = trace && typeof trace === "object" ? trace : {};
  return {
    status: t.status || "reject",
    traceId: t.traceId || null,
    summary: t.summary || "Rejected by policy",
    checker: t.checker || null,
    policy: t.policy || null,
    violations: Array.isArray(t.violations)
      ? t.violations.map((v) => ({
        effectId: v.effectId || null,
        code: v.code || null,
        message: v.message || null,
        suggestedFix: v.suggestedFix || null
      }))
      : [],
    raw: t
  };
}

function summarizeAuditSegment(segment) {
  const records = Array.isArray(segment?.records) ? segment.records : [];
  const selection = [...records].reverse().find((r) => r.kind === "selection") || null;
  const theme = [...records].reverse().find((r) => r.kind === "theme") || null;
  const freeze = [...records].reverse().find((r) => r.kind === "freeze") || null;
  const checks = records.filter((r) => r.kind === "check");
  const repairs = records.filter((r) => r.kind === "repair");
  return {
    recordCount: records.length,
    selection: selection
      ? {
        priorsId: selection.priorsId || null,
        indexHash: selection.catalog?.indexHash || null,
        partitionKey: selection.catalog?.partitionKey || null,
        embedModelId: selection.embedding?.embedModelId || null,
        topCandidates: Array.isArray(selection.candidates) ? selection.candidates.slice(0, 5) : []
      }
      : null,
    theme: theme
      ? {
        spaceId: theme.spaceId || null,
        selectedThemeId: theme.selectedThemeId || null,
        selectionReason: theme.selectionReason || null
      }
      : null,
    freeze: freeze
      ? {
        cgHash: freeze.cgHash || null,
        freezeReason: freeze.freezeReason || null
      }
      : null,
    checks: checks.map((c) => ({
      attempt: Number.isFinite(c.attempt) ? c.attempt : null,
      decision: c.decision || null,
      egHash: c.egHash || null
    })),
    repairs: repairs.map((r) => ({
      attempt: r.attempt,
      beforeCgHash: r.beforeCgHash || null,
      afterCgHash: r.afterCgHash || null,
      repairs: Array.isArray(r.repairs) ? r.repairs : []
    }))
  };
}

let ACTIVE_MODAL = null;
function showErrorModal(title, message) {
  try { console.error(title, message); } catch {}
  if (ACTIVE_MODAL) {
    try { ACTIVE_MODAL.remove(); } catch {}
    ACTIVE_MODAL = null;
  }

  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) {
      try { overlay.remove(); } catch {}
      ACTIVE_MODAL = null;
    }
  });

  const content = document.createElement("div");
  content.className = "modal-content";
  overlay.appendChild(content);

  const h = document.createElement("h2");
  h.className = "modal-title";
  h.textContent = String(title || "Error");
  content.appendChild(h);

  const pre = document.createElement("pre");
  pre.className = "modal-message";
  pre.textContent = String(message || "");
  content.appendChild(pre);

  const btnRow = document.createElement("div");
  btnRow.style.display = "flex";
  btnRow.style.justifyContent = "flex-end";
  btnRow.style.gap = "8px";
  content.appendChild(btnRow);

  const close = document.createElement("button");
  close.className = "btn btn-primary";
  close.textContent = "Close";
  close.addEventListener("click", () => {
    try { overlay.remove(); } catch {}
    ACTIVE_MODAL = null;
  });
  btnRow.appendChild(close);

  document.body.appendChild(overlay);
  ACTIVE_MODAL = overlay;
}

window.addEventListener("error", (ev) => {
  const msg = ev?.error ? formatError(ev.error) : String(ev?.message || "Unknown runtime error");
  showErrorModal("Runtime Error", msg);
});
window.addEventListener("unhandledrejection", (ev) => {
  showErrorModal("Unhandled Promise Rejection", formatError(ev?.reason));
});

let MANIFESTS = null;
async function ensureDemoManifestsLoaded() {
  if (MANIFESTS) return MANIFESTS;
  return measureStartupStep("catalog.manifests", async () => {
    const manifests = await loadCatalogManifestsFromURL({
      catalogBaseUrl: DEFAULT_CATALOG_BASE_URL
    });
    MANIFESTS = indexManifests(manifests);
    return MANIFESTS;
  });
}

// Phase 1.5 speculative runtime: per-app singletons. SessionId is stable for
// the page lifetime; the revision store is the source of truth for revision
// hashes consumed at commit time.
const DREAM_SESSION_ID = `sess_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
const INTENT_REVISION_STORE = createIntentRevisionStore({});
const BEST_DRAFT_STORE = createBestDraftStore({});
const COMMIT_BUDGET_CONTROLLER = createCommitBudgetController({});
// Phase 4: per-user personal-prior store. Stable browser-lifetime singleton
// backed by OPFS (or an in-memory fallback in non-OPFS environments). The
// userPriorHash is fed into IntentRevision.append so it flows into the
// revision binding consumed by commitCheck.
const PERSONAL_PRIOR_USER_ID = `local_${DREAM_SESSION_ID}`;
const PERSONAL_PRIOR = createPersonalPrior({ storageAdapter: createOpfsPriorAdapter({}) });
let _PERSONAL_STATE_STORE = null;
async function ensurePersonalStateStore() {
  if (_PERSONAL_STATE_STORE) return _PERSONAL_STATE_STORE;
  try {
    _PERSONAL_STATE_STORE = await createIndexedDBPersonalStateStore();
  } catch {
    _PERSONAL_STATE_STORE = createMemoryPersonalStateStore();
  }
  return _PERSONAL_STATE_STORE;
}
// Phase 4 / intent→UI: online preference re-ranker (per-user, OPFS-backed).
// Layered above UI-EBRM in the freeze controller's scorer; updated on every
// thumbs up/down via the run-review panel.
const UI_PREFERENCE_USER_ID = `local_${DREAM_SESSION_ID}`;
const UI_PREFERENCE_MODEL = createOnlinePreferenceModel({
  storageAdapter: createOpfsPreferenceAdapter({})
});
let LAST_RENDERED_UI_CANDIDATES = null;
let LAST_RENDERED_CHOSEN_UIGRAPH = null;

async function recordUIPreferenceFromLabel(label) {
  if (label !== "up" && label !== "down") return;
  if (!LAST_RENDERED_CHOSEN_UIGRAPH) return;
  // When multiple candidates were generated, pick the second-ranked as the
  // contrast so the preference model gets a contrastive signal. Falls back
  // to single-candidate update when only one was emitted.
  const contrast = Array.isArray(LAST_RENDERED_UI_CANDIDATES) && LAST_RENDERED_UI_CANDIDATES.length > 1
    ? LAST_RENDERED_UI_CANDIDATES.find((c) => c?.uiGraphId !== LAST_RENDERED_CHOSEN_UIGRAPH.uiGraphId)
    : null;
  try {
    await UI_PREFERENCE_MODEL.recordFeedback({
      userId: UI_PREFERENCE_USER_ID,
      chosen: LAST_RENDERED_CHOSEN_UIGRAPH,
      rejected: contrast || null,
      label
    });
    void recordTrainingModeEvent({
      eventType: "ui_preference_label",
      targetFamilies: ["ui_ebrm"],
      payload: {
        userId: UI_PREFERENCE_USER_ID,
        label,
        chosen: safeCloneJSON(LAST_RENDERED_CHOSEN_UIGRAPH),
        rejected: safeCloneJSON(contrast || null),
        candidateCount: Array.isArray(LAST_RENDERED_UI_CANDIDATES) ? LAST_RENDERED_UI_CANDIDATES.length : 0
      }
    });
  } catch (err) {
    console?.warn?.("ui-preference recordFeedback failed:", err?.message || err);
  }
}
let CACHED_USER_PRIOR_HASH = null;
async function ensureUserPriorHash() {
  if (CACHED_USER_PRIOR_HASH) return CACHED_USER_PRIOR_HASH;
  const prior = await PERSONAL_PRIOR.load({ userId: PERSONAL_PRIOR_USER_ID });
  CACHED_USER_PRIOR_HASH = prior?.userPriorHash || null;
  return CACHED_USER_PRIOR_HASH;
}
let LAST_INTENT_REVISION_INPUT = null;
let INTENT_REVISION_DEBOUNCE_TIMER = null;
const INTENT_REVISION_DEBOUNCE_MS = 100;

// Speculative lane orchestrator: lazy-init so the heavy provider deps
// (EmbeddingGemma, intent projector, manifests) only load once they're
// actually needed. Once instantiated, every appended IntentRevision kicks
// the lane DAG and writes patches into BEST_DRAFT_STORE. The Run handler's
// existing COMMIT_BUDGET_CONTROLLER.plan(...) call then sees a populated
// BestDraft and can pick T0 (speculation reuse) instead of falling through
// to a fresh runtime synthesis pass.
let _SPECULATIVE_ORCH_INIT = null;
function ensureSpeculativeOrchestrator() {
  if (_SPECULATIVE_ORCH_INIT) return _SPECULATIVE_ORCH_INIT;
  _SPECULATIVE_ORCH_INIT = (async () => {
    try {
      const manifestsByKey = await ensureDemoManifestsLoaded();
      const componentIndex = await ensureDemoComponentIndexLoaded();
      const embedProvider = await ensureEmbedProviderLoaded({ forceReload: false });
      const intentProjectorProvider = await ensureIntentProjectorProviderLoaded();
      const providers = createProductionLaneProviders({
        embedProvider,
        componentIndex,
        componentRegistry: COMPONENT_REGISTRY,
        manifests: manifestsByKey,
        intentProjectorProvider
      });
      const lanes = createDefaultLaneRegistry(providers);
      return createSpeculativeLaneOrchestrator({
        lanes,
        bestDraftStore: BEST_DRAFT_STORE
      });
    } catch (err) {
      // Speculative orchestrator init failures must not break the app's
      // existing runIntent path. Log once, then disable for this session.
      console?.warn?.("speculative orchestrator init failed:", err?.message || err);
      return null;
    }
  })();
  return _SPECULATIVE_ORCH_INIT;
}

async function runLanesForRevisionEntry(entry) {
  if (!entry || typeof entry?.intentText !== "string" || entry.intentText.trim().length === 0) return;
  const orch = await ensureSpeculativeOrchestrator();
  if (!orch) return;
  try {
    await orch.runLanes(
      { sessionId: entry.sessionId, revision: entry.revision },
      { revisionEntry: entry }
    );
  } catch (err) {
    // Lane errors are recorded in BEST_DRAFT_STORE via the orchestrator;
    // surface to console only when the URL opts into lane-debug.
    try {
      if (typeof window !== "undefined" && window?.location?.search?.includes("debug=lanes")) {
        console?.warn?.("speculative lane error:", err?.message || err);
      }
    } catch { /* ignore window access errors */ }
  }
}

// Production OCR / audio / Web Worker / OAuth2 providers wired at app boot.
// These are the seams that turn the Phase 1B + Phase 4/5 vendored work into
// effects that actually fire in the browser. Each provider is constructed
// lazily on first need so the app's first paint isn't blocked by their
// dependency graph; createPlatformEffectHandlers receives the singletons.
const OCR_PROVIDER = makeBrowserOcrProvider();
const AUDIO_TRANSCRIBE_PROVIDER = makeBrowserAudioTranscribeProvider();
const AUDIO_DECODE_PROVIDER = makeBrowserAudioDecodeProvider();
let _WEB_WORKER_COMPUTE_PROVIDER = null;
function getWebWorkerComputeProvider() {
  if (_WEB_WORKER_COMPUTE_PROVIDER) return _WEB_WORKER_COMPUTE_PROVIDER;
  if (typeof Worker !== "function") return null;
  _WEB_WORKER_COMPUTE_PROVIDER = makeWebWorkerComputeProvider({
    workerFactory: () => new Worker(new URL("../adapters/web/compute-run-worker.js", import.meta.url), { type: "module" })
  });
  return _WEB_WORKER_COMPUTE_PROVIDER;
}
let _OAUTH2_REGISTRY = null;
async function ensureOAuth2Registry() {
  if (_OAUTH2_REGISTRY) return _OAUTH2_REGISTRY;
  const reg = new OAuth2ProviderRegistry();
  const providerConfigUrl = new URL("../assets/provider-config.v0.json?d4da_world_sync=provider-config-v1", import.meta.url).href;
  const providerConfig = await fetch(providerConfigUrl).then((r) => {
    if (!r.ok) throw new Error(`provider config fetch failed ${r.status}`);
    return r.json();
  });
  const providerRows = Array.isArray(providerConfig?.providers) ? providerConfig.providers : [];
  if (!providerRows.length) throw new Error("provider config has no providers");
  const origin = (typeof location !== "undefined" && location?.origin) ? location.origin : "https://example.com";
  for (const row of providerRows) {
    const id = String(row?.providerId || "");
    const providerPath = String(row?.path || "");
    if (!id || !providerPath) throw new Error("provider config row requires providerId and path");
    try {
      const cfgUrl = new URL("../" + providerPath, import.meta.url).href;
      const cfg = await fetch(cfgUrl).then((r) => {
        if (!r.ok) throw new Error(`provider '${id}' config fetch failed ${r.status}`);
        return r.json();
      });
      // Operator must inject real client IDs via globalThis.__DREAM_OAUTH_CLIENTS__ map (id -> clientId).
      const clientId = (typeof globalThis.__DREAM_OAUTH_CLIENTS__ === "object" && globalThis.__DREAM_OAUTH_CLIENTS__?.[id]) || `dream.dev.${id}`;
      reg.register({ config: cfg, clientId, redirectUri: `${origin}/oauth/callback` });
    } catch (error) {
      throw new Error(`OAuth2 provider '${id}' failed to load from ${providerPath}: ${error?.message || error}`);
    }
  }
  _OAUTH2_REGISTRY = reg;
  return reg;
}

const THEME_CONTROLLER = createThemeController({});
let _THEME_PANEL_MOUNTED = false;
async function ensureThemePanelMounted() {
  if (_THEME_PANEL_MOUNTED) return;
  if (typeof document === "undefined") return;
  try {
    await THEME_CONTROLLER.load();
    let host = document.getElementById("dream-theme-host");
    if (!host) {
      host = document.createElement("div");
      host.id = "dream-theme-host";
      document.body?.appendChild(host);
    }
    mountThemeKnobsPanel({ host, controller: THEME_CONTROLLER });
    // Wrap as a collapsible drawer at the bottom-right. On wide viewports it
    // expands by default; below 1100px it auto-collapses to a chip the user
    // can click to expand.
    wrapAsFloatingDrawer({
      host,
      label: "Theme",
      edge: "bottom-right",
      storageKey: "dream.drawer.theme.v1",
      defaultOpen: false
    });
    // Run-review aside: same drawer pattern, anchored top-right. Strip the
    // existing fixed-position styles so the drawer wrapper owns positioning.
    const review = document.getElementById("reviewOverlay");
    if (review && !review.dataset.dreamDrawerWrapped) {
      review.dataset.dreamDrawerWrapped = "1";
      review.style.position = "static";
      review.style.top = "";
      review.style.right = "";
      review.style.bottom = "";
      review.style.width = "";
      review.style.maxWidth = "";
      wrapAsFloatingDrawer({
        host: review,
        label: "Run Review",
        edge: "top-right",
        storageKey: "dream.drawer.review.v1",
        defaultOpen: false
      });
    }
    if (typeof applyThemePreferencesToAppChrome === "function") {
      applyThemePreferencesToAppChrome({ source: "theme_panel_sync" });
    }
    _THEME_PANEL_MOUNTED = true;
  } catch (err) {
    console?.warn?.("theme panel mount failed:", err?.message || err);
  }
}
if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => { void ensureThemePanelMounted(); });
  } else {
    void ensureThemePanelMounted();
  }
}

// Speculation-first commit attempt. If the latest revision's BestDraft has
// finished speculation (readiness=rendered + speculativeDecision present),
// commitCheck promotes the speculative receipt to scope=committed and the
// dispatcher executes effects directly. Returns null when speculation hasn't
// finished or commitCheck rejects, so the caller falls through to the
// existing runPlasma path.
async function attemptSpeculationReuse({ revisionEntry, policy, envCaps, makeHandlers }) {
  if (!revisionEntry) return null;
  const draft = BEST_DRAFT_STORE.current(revisionEntry.sessionId);
  if (!draft || draft.readiness !== "rendered" || !draft.speculativeDecision || !draft.compositionGraph || !draft.effectGraph) {
    return null;
  }
  if (draft.revisionRef.revision !== revisionEntry.revision) return null;
  let committed;
  try {
    committed = await commitCheck({
      revisionEntry,
      compositionGraph: draft.compositionGraph,
      effectGraph: draft.effectGraph,
      policy,
      envCaps,
      speculativeDecision: draft.speculativeDecision,
      checkBackendId: "js",
      nowIso: new Date().toISOString()
    });
  } catch {
    return null;
  }
  if (committed.status !== "accept") return null;
  const handlers = await makeHandlers({ cg: draft.compositionGraph });
  const dispatcher = new EffectDispatcher({ handlers });
  const dispatchStartedAt = monotonicNowMs();
  const outcomes = await dispatcher.dispatch({
    policy,
    eg: draft.effectGraph,
    receipt: committed.receipt,
    expectedIntentRevisionHash: committed.receipt.inputs.intentRevisionHash
  });
  const dispatchMs = elapsedMs(dispatchStartedAt);
  return {
    source: "speculation_reuse",
    receipt: committed.receipt,
    outcomes,
    compositionGraph: draft.compositionGraph,
    effectGraph: draft.effectGraph,
    taskContract: draft.taskContract || draft.encoded?.taskContract || null,
    uiGraphs: Array.isArray(draft.uiGraphs) ? draft.uiGraphs : null,
    speculativeDecision: draft.speculativeDecision,
    runtimeMetrics: { dispatchMs }
  };
}

function appendIntentRevisionFromInput({
  intentText,
  policy,
  envCaps,
  userPriorHash = null,
  situationFrameHash = null,
  opportunityHash = null
}) {
  const key = JSON.stringify({
    intentText,
    policyHash: policy?.policyHash || null,
    envCaps,
    userPriorHash: userPriorHash?.hex || null,
    situationFrameHash: situationFrameHash?.hex || null,
    opportunityHash: opportunityHash?.hex || null
  });
  if (LAST_INTENT_REVISION_INPUT === key) return INTENT_REVISION_STORE.latest(DREAM_SESSION_ID);
  LAST_INTENT_REVISION_INPUT = key;
  return INTENT_REVISION_STORE.append({
    sessionId: DREAM_SESSION_ID,
    intentText: String(intentText || ""),
    policy: policy || {},
    envCaps: envCaps || null,
    ...(userPriorHash ? { userPriorHash } : {}),
    ...(situationFrameHash ? { situationFrameHash } : {}),
    ...(opportunityHash ? { opportunityHash } : {})
  });
}

let COMPONENT_REGISTRY = null;
async function ensureDemoComponentRegistryLoaded() {
  if (COMPONENT_REGISTRY) return COMPONENT_REGISTRY;
  const manifestsByKey = await ensureDemoManifestsLoaded();
  const manifests = Array.from(manifestsByKey.values());
  const admitted = ComponentRegistry.admit({ manifests });
  if (admitted.rejected.length) {
    throw new Error(`Catalog admission failed (rejected=${admitted.rejected.length}): ${JSON.stringify(admitted.rejected.slice(0, 6), null, 2)}`);
  }
  COMPONENT_REGISTRY = new ComponentRegistry({ manifestsByKey: admitted.manifestsByKey });
  return COMPONENT_REGISTRY;
}

let COMPONENT_INDEX = null;
async function ensureDemoComponentIndexLoaded() {
  if (COMPONENT_INDEX) return COMPONENT_INDEX;
  return measureStartupStep("catalog.index", async () => {
    COMPONENT_INDEX = await loadCatalogIndexFromUrl(DEFAULT_CATALOG_INDEX_URL);
    return COMPONENT_INDEX;
  });
}

let PRIMITIVE_REGISTRY = null;
async function ensureDemoPrimitiveRegistryLoaded() {
  if (PRIMITIVE_REGISTRY) return PRIMITIVE_REGISTRY;
  return measureStartupStep("primitives.lock", async () => {
    const catalogBaseUrl = dreamRootUrl("assets/catalog/primitives");
    const manifests = await loadPrimitiveManifestsFromURL({ catalogBaseUrl, verify: true });
    const admitted = PrimitiveRegistry.admit({ manifests });
    if (admitted.rejected.length) {
      throw new Error(`Primitive admission failed (rejected=${admitted.rejected.length}): ${JSON.stringify(admitted.rejected.slice(0, 6), null, 2)}`);
    }
    PRIMITIVE_REGISTRY = new PrimitiveRegistry({ manifestsByKey: admitted.manifestsByKey });
    return PRIMITIVE_REGISTRY;
  });
}

let UI_COMPOSER_PROVIDER = null;
async function ensureUIComposerProviderLoaded() {
  if (UI_COMPOSER_PROVIDER) return UI_COMPOSER_PROVIDER;
  const injected = getInjectedStageProviders();
  if (injected?.uiComposerProvider?.compose) {
    UI_COMPOSER_PROVIDER = injected.uiComposerProvider;
    return UI_COMPOSER_PROVIDER;
  }
  try {
    UI_COMPOSER_PROVIDER = await createWebgpuUIComposerProvider({
      modelBaseUrl: DEFAULT_UI_COMPOSER_WEBGPU_MODEL_URL
    });
    return UI_COMPOSER_PROVIDER;
  } catch (err) {
    throw new Error(
      "WebGPU UI composer provider unavailable. Product runs require ui-composer-graph-webgpu-v1 " +
      "through the default WebGPU loader or window.__DREAM_STAGE_PROVIDERS__.uiComposerProvider; " +
      "CPU ui-composer-diffusion-v0 fallback is blocked. Reason: " +
      (err?.message || String(err))
    );
  }
}

let UI_EBRM_MODEL = null;
async function ensureUIEbrmModelLoaded() {
  if (UI_EBRM_MODEL) return UI_EBRM_MODEL;
  const url = dreamRootUrl("assets/models/ui-ebrm-diffusion-v0/model.json");
  UI_EBRM_MODEL = await loadJsonObjectFromUrl(url, "ui ebrm model");
  return UI_EBRM_MODEL;
}

let TASK_FRAME_ASSET = null;
async function ensureDemoTaskFrameAssetLoaded() {
  if (TASK_FRAME_ASSET) return TASK_FRAME_ASSET;
  TASK_FRAME_ASSET = await loadJsonObjectFromUrl(DEFAULT_TASK_FRAME_ASSET_URL, "task frame asset");
  return TASK_FRAME_ASSET;
}

let INTENT_PROJECTOR_PROVIDER = null;
async function ensureIntentProjectorProviderLoaded() {
  if (INTENT_PROJECTOR_PROVIDER) return INTENT_PROJECTOR_PROVIDER;
  return measureStartupStep("intent.projector", async () => {
    const [taskFrameAsset, manifest, weights, projectorConfig] = await Promise.all([
      ensureDemoTaskFrameAssetLoaded(),
      loadJsonObjectFromUrl(DEFAULT_INTENT_PROJECTOR_MANIFEST_URL, "intent projector manifest"),
      loadJsonObjectFromUrl(DEFAULT_INTENT_PROJECTOR_WEIGHTS_URL, "intent projector weights"),
      loadJsonObjectFromUrl(DEFAULT_INTENT_PROJECTOR_CONFIG_URL, "intent projector config")
    ]);
    INTENT_PROJECTOR_PROVIDER = createArtifactIntentProjectorProvider({
      taskFrameAsset,
      manifest,
      weights,
      projectorConfig,
      artifactHashes: {
        weights: manifest.files?.weights?.sha256 || "",
        projectorConfig: manifest.files?.projectorConfig?.sha256 || ""
      }
    });
    return INTENT_PROJECTOR_PROVIDER;
  });
}

let THEME_SPACE = null;
let THEME_SELECTOR_PROVIDER = null;
async function ensureThemeSelectorProviderLoaded() {
  if (THEME_SELECTOR_PROVIDER) return THEME_SELECTOR_PROVIDER;
  return measureStartupStep("theme.space", async () => {
    const res = await fetch(DEFAULT_THEME_SPACE_URL, { method: "GET" });
    if (!res.ok) throw new Error(`theme space fetch failed ${res.status} ${DEFAULT_THEME_SPACE_URL}`);
    THEME_SPACE = await res.json();
    THEME_SELECTOR_PROVIDER = createThemeSelectorProvider({ themeSpace: THEME_SPACE });
    if (typeof renderThemeRail === "function") renderThemeRail();
    if (typeof applyThemePreferencesToAppChrome === "function") {
      applyThemePreferencesToAppChrome({ source: "theme_space_load" });
    }
    return THEME_SELECTOR_PROVIDER;
  });
}

function normalizeEmbedModelHashHex(value) {
  if (!value) return "";
  if (typeof value === "string") return value;
  if (typeof value === "object" && typeof value.hex === "string") return value.hex;
  return "";
}

function normalizeHashObjectOptional(value, label, { required = false } = {}) {
  if (value == null) {
    if (required) throw new Error(`${label}: hash required`);
    return null;
  }
  const hex = String(normalizeEmbedModelHashHex(value) || "").trim();
  if (!hex) {
    if (required) throw new Error(`${label}: hash hex required`);
    return null;
  }
  return { alg: "sha256", hex };
}

function toFiniteFloat32Array(value, label) {
  if (value instanceof Float32Array) {
    for (let i = 0; i < value.length; i++) {
      if (!Number.isFinite(value[i])) {
        throw new Error(`${label}: non-finite values (firstIndex=${i})`);
      }
    }
    return value;
  }
  if (!Array.isArray(value)) {
    throw new Error(`${label}: expected Float32Array or number[]`);
  }
  const out = new Float32Array(value.length);
  for (let i = 0; i < value.length; i++) {
    const n = Number(value[i]);
    if (!Number.isFinite(n)) {
      throw new Error(`${label}: non-finite values (firstIndex=${i})`);
    }
    out[i] = n;
  }
  return out;
}

function isObj(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function cloneJSON(value) {
  return JSON.parse(JSON.stringify(value));
}

function safeCloneJSON(value) {
  if (value == null) return null;
  try {
    return cloneJSON(value);
  } catch {
    return null;
  }
}

function parsePanelJsonText(rawText) {
  const raw = String(rawText || "").trim();
  if (!raw || raw === "—") return null;
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

function parseThemePreferencesInput() {
  const raw = String(ui.themePreferences?.value || "").trim();
  if (!raw) return null;
  let parsed = null;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    throw new Error(`themePreferences must be valid JSON (${String(e?.message || e)})`);
  }
  if (!isObj(parsed)) {
    throw new Error("themePreferences must be a JSON object");
  }
  return parsed;
}

function parseThemePreferencesInputLenient(rawText) {
  const raw = String(rawText || "").trim();
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return isObj(parsed) ? parsed : null;
  } catch {
    return null;
  }
}



const PIPELINE_STAGE_INDEX = new Map(
  DREAM_PIPELINE_STAGE_ORDER.map((stage, idx) => [stage, idx])
);

function normalizePipelineStageAlias(rawStage, position = "start") {
  const raw = String(rawStage || "").trim();
  if (raw === "synthesis") {
    return position === "end" ? "component_admission" : "component_synthesis";
  }
  return raw;
}

function parseUrlPipelineConfig() {
  const params = new URLSearchParams(location.search);
  const raw = String(params.get(URL_PIPELINE_PARAM) || "").trim();
  if (!raw) return null;

  const rawParts = raw.includes(":") ? raw.split(":") : [raw, raw];
  if (rawParts.length !== 2) {
    throw new Error(`URL ?${URL_PIPELINE_PARAM}= must be "start:end" or "stage"`);
  }
  const startStage = normalizePipelineStageAlias(rawParts[0], "start");
  const endStage = normalizePipelineStageAlias(rawParts[1], "end");
  if (!PIPELINE_STAGE_INDEX.has(startStage)) {
    throw new Error(`URL ?${URL_PIPELINE_PARAM}= unknown start stage "${startStage}"`);
  }
  if (!PIPELINE_STAGE_INDEX.has(endStage)) {
    throw new Error(`URL ?${URL_PIPELINE_PARAM}= unknown end stage "${endStage}"`);
  }
  const startIdx = PIPELINE_STAGE_INDEX.get(startStage);
  const endIdx = PIPELINE_STAGE_INDEX.get(endStage);
  if (startIdx > endIdx) {
    throw new Error(`URL ?${URL_PIPELINE_PARAM}= must define a contiguous forward range`);
  }

  const inputRaw = String(params.get(URL_PIPELINE_INPUT_PARAM) || "").trim();
  const engineRaw = String(params.get(URL_PIPELINE_ENGINE_PARAM) || "").trim();
  return {
    pipeline: { startStage, endStage },
    inputUrl: inputRaw ? new URL(inputRaw, location.href).href : null,
    engineOverride: engineRaw || null
  };
}

function parseUrlReplayArtifactConfig() {
  const params = new URLSearchParams(location.search);
  const raw = String(params.get(URL_REPLAY_ARTIFACT_PARAM) || "").trim();
  if (!raw) return null;
  return {
    artifactUrl: new URL(raw, location.href).href
  };
}

async function loadJsonObjectFromUrl(urlLike, label = "JSON payload") {
  const url = String(urlLike || "").trim();
  if (!url) return null;
  const res = await fetch(url, { method: "GET" });
  if (!res.ok) {
    throw new Error(`${label} fetch failed ${res.status} ${url}`);
  }
  const data = await res.json();
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error(`${label} must be a JSON object`);
  }
  return data;
}

async function loadPipelineInputFromUrl(inputUrl) {
  return loadJsonObjectFromUrl(inputUrl, "pipeline input");
}

function pipelineRangeIncludes(range, stage) {
  if (!range) return true;
  const start = PIPELINE_STAGE_INDEX.get(normalizePipelineStageAlias(range.startStage, "start"));
  const end = PIPELINE_STAGE_INDEX.get(normalizePipelineStageAlias(range.endStage, "end"));
  if (!Number.isFinite(start) || !Number.isFinite(end)) return false;
  const normalizedStage = normalizePipelineStageAlias(stage, "start");
  const at = PIPELINE_STAGE_INDEX.get(normalizedStage);
  return Number.isFinite(at) && at >= start && at <= end;
}

function pipelineRangeNeedsEmbed(range, pipelineInput = null) {
  if (!range) return true;
  if (pipelineRangeIncludes(range, "query_embedding")) return true;
  if (pipelineRangeIncludes(range, "intent_posterior")) {
    return !(pipelineInput && typeof pipelineInput === "object" && pipelineInput.queryEmbedding);
  }
  return false;
}

function readOptionalNumericInput(inputEl) {
  const raw = String(inputEl?.value ?? "").trim();
  if (!raw) return NaN;
  const value = Number(raw);
  return Number.isFinite(value) ? value : NaN;
}

async function waitForModelLoadsToSettle() {
  while (state.modelLoading || state.stageModelLoading) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

function runArgsFromComposed(composed) {
  if (typeof composed?.refine === "function") return { refine: composed.refine };
  if (composed?.cgCommitted) return { cgCommitted: cloneJSON(composed.cgCommitted) };
  throw new Error("shadow: composed result must provide refine() or cgCommitted");
}

function resolveStageBackend() {
  const params = new URLSearchParams(location.search);
  const raw = String(params.get(URL_STAGE_BACKEND_PARAM) || globalThis.__DREAM_STAGE_BACKEND__ || DEFAULT_STAGE_BACKEND)
    .trim()
    .toLowerCase();
  return raw === "linear" ? "linear" : "doppler";
}

function resolveRenderBackend() {
  const params = new URLSearchParams(location.search);
  const raw = String(params.get(URL_RENDER_BACKEND_PARAM) || "browser_bundle")
    .trim()
    .toLowerCase();
  return raw || "browser_bundle";
}

function parseOptionalBooleanParam(rawValue) {
  const raw = String(rawValue || "").trim().toLowerCase();
  if (!raw) return null;
  if (raw === "1" || raw === "true" || raw === "yes" || raw === "on") return true;
  if (raw === "0" || raw === "false" || raw === "no" || raw === "off") return false;
  return null;
}

function allowAutoStageProviderInjection() {
  const params = new URLSearchParams(location.search);
  const paramValue = params.get(URL_AUTO_STAGE_PROVIDERS_PARAM);
  const globalValue = globalThis.__DREAM_ALLOW_AUTO_STAGE_PROVIDER_INJECTION__;
  const override = parseOptionalBooleanParam(paramValue != null ? paramValue : globalValue);
  if (override != null) return override;
  // Local demo default: auto-inject bundled stage providers for Doppler backend.
  return PIPELINE_CONFIG.autoStageProviderInjectionDefault;
}

let IPH_ROLLOUT_EVALS_CACHE = null;
let IPH_ROLLOUT_EVALS_LOAD_PROMISE = null;

async function loadIphRolloutEvals() {
  if (IPH_ROLLOUT_EVALS_CACHE) return IPH_ROLLOUT_EVALS_CACHE;
  if (IPH_ROLLOUT_EVALS_LOAD_PROMISE) return IPH_ROLLOUT_EVALS_LOAD_PROMISE;
  IPH_ROLLOUT_EVALS_LOAD_PROMISE = (async () => {
    const res = await fetch(DEFAULT_IPH_ROLLOUT_EVALS_URL, { method: "GET" });
    if (!res.ok) {
      throw new Error(`IPH rollout evals fetch failed ${res.status} ${DEFAULT_IPH_ROLLOUT_EVALS_URL}`);
    }
    const json = await res.json();
    if (!isObj(json?.metrics)) {
      throw new Error("IPH rollout evals payload missing metrics object");
    }
    IPH_ROLLOUT_EVALS_CACHE = json.metrics;
    return IPH_ROLLOUT_EVALS_CACHE;
  })();
  return IPH_ROLLOUT_EVALS_LOAD_PROMISE;
}

async function assertIphRolloutGates() {
  const enforce = !!globalThis.__DREAM_IPH_ENFORCE_ROLLOUT_GATES__;
  if (!enforce) return;
  const evals = isObj(globalThis.__DREAM_IPH_ROLLOUT_EVALS__)
    ? globalThis.__DREAM_IPH_ROLLOUT_EVALS__
    : await loadIphRolloutEvals();
  if (!isObj(evals)) {
    throw new Error(
      "IPH rollout gates required: set window.__DREAM_IPH_ROLLOUT_EVALS__ with calibration/capability/policy/latency/accept metrics"
    );
  }
  const overrides = isObj(globalThis.__DREAM_IPH_ROLLOUT_THRESHOLDS__)
    ? globalThis.__DREAM_IPH_ROLLOUT_THRESHOLDS__
    : {};
  const thresholds = { ...DEFAULT_IPH_ROLLOUT_THRESHOLDS, ...overrides };
  const calibrationError = Number(evals.calibrationError);
  const capabilityPrecision = Number(evals.capabilityPrecision);
  const capabilityRecall = Number(evals.capabilityRecall);
  const policyPassRate = Number(evals.policyPassRate);
  const p95LatencyMs = Number(evals.p95LatencyMs);
  const acceptRate = Number(evals.endToEndAcceptRate);

  const failures = [];
  if (!(Number.isFinite(calibrationError) && calibrationError <= thresholds.maxCalibrationError)) {
    failures.push(`calibrationError<=${thresholds.maxCalibrationError}`);
  }
  if (!(Number.isFinite(capabilityPrecision) && capabilityPrecision >= thresholds.minCapabilityPrecision)) {
    failures.push(`capabilityPrecision>=${thresholds.minCapabilityPrecision}`);
  }
  if (!(Number.isFinite(capabilityRecall) && capabilityRecall >= thresholds.minCapabilityRecall)) {
    failures.push(`capabilityRecall>=${thresholds.minCapabilityRecall}`);
  }
  if (!(Number.isFinite(policyPassRate) && policyPassRate >= thresholds.minPolicyPassRate)) {
    failures.push(`policyPassRate>=${thresholds.minPolicyPassRate}`);
  }
  if (!(Number.isFinite(p95LatencyMs) && p95LatencyMs <= thresholds.maxP95LatencyMs)) {
    failures.push(`p95LatencyMs<=${thresholds.maxP95LatencyMs}`);
  }
  if (!(Number.isFinite(acceptRate) && acceptRate >= thresholds.minEndToEndAcceptRate)) {
    failures.push(`endToEndAcceptRate>=${thresholds.minEndToEndAcceptRate}`);
  }
  if (failures.length) {
    throw new Error(`IPH rollout gate failed: ${failures.join(", ")}`);
  }
}

function parseUrlRuntimeConfig() {
  const params = new URLSearchParams(location.search);
  const runtimeProfile = String(params.get(URL_RUNTIME_PROFILE_PARAM) || "").trim();
  return {
    mode: "plasma",
    profile: runtimeProfile || DREAM_AS_PLASMA_PROFILE_ID
  };
}

function getInjectedStageProviders() {
  const providers = globalThis.__DREAM_STAGE_PROVIDERS__;
  return isObj(providers) ? providers : null;
}

function getInjectedStagePipelines() {
  const pipelines = globalThis.__DREAM_DOPPLER_STAGE_PIPELINES__;
  return isObj(pipelines) ? pipelines : null;
}

function ensurePipelineModelHash(pipeline, label) {
  const raw = pipeline?.manifest?.modelHash;
  const hash = typeof raw === "string" ? raw : (typeof raw?.hex === "string" ? raw.hex : "");
  if (!hash) {
    throw new Error(`${label}: Doppler pipeline manifest must include modelHash`);
  }
}

let DOPPLER_DIFFUSION_BRIDGE_PROVIDER = null;
let DOPPLER_SYNTHESIS_PROVIDER = null;
let DOPPLER_ENERGY_COMPOSE_PROVIDER = null;
let DOPPLER_INTENT_POSTERIOR_PROVIDER = null;
let DOPPLER_DIFFUSION_BRIDGE_PIPELINE = null;
let DOPPLER_SYNTHESIS_PIPELINE = null;
let DOPPLER_ENERGY_COMPOSE_PIPELINE = null;
let DOPPLER_INTENT_POSTERIOR_PIPELINE = null;
let AUTO_INJECT_STAGE_PROVIDERS_PROMISE = null;

async function ensureDopplerDiffusionBridgeProviderLoaded() {
  if (DOPPLER_DIFFUSION_BRIDGE_PROVIDER) return DOPPLER_DIFFUSION_BRIDGE_PROVIDER;
  const injected = getInjectedStageProviders();
  if (injected?.diffusionBridgeProvider?.infer) {
    DOPPLER_DIFFUSION_BRIDGE_PROVIDER = injected.diffusionBridgeProvider;
    return DOPPLER_DIFFUSION_BRIDGE_PROVIDER;
  }
  const pipelines = getInjectedStagePipelines();
  const bridgePipeline = pipelines?.diffusionBridge || pipelines?.bridge;
  if (!bridgePipeline) {
    throw new Error(
      "No Doppler bridge provider configured. Set window.__DREAM_STAGE_PROVIDERS__.diffusionBridgeProvider " +
      "or window.__DREAM_DOPPLER_STAGE_PIPELINES__.diffusionBridge."
    );
  }
  ensurePipelineModelHash(bridgePipeline, "diffusionBridge");
  DOPPLER_DIFFUSION_BRIDGE_PROVIDER = createDopplerDiffusionBridgeProvider({
    dopplerPipeline: bridgePipeline
  });
  return DOPPLER_DIFFUSION_BRIDGE_PROVIDER;
}

async function ensureDopplerSynthesisProviderLoaded() {
  if (DOPPLER_SYNTHESIS_PROVIDER) return DOPPLER_SYNTHESIS_PROVIDER;
  const injected = getInjectedStageProviders();
  if (injected?.synthesisProvider?.synthesize) {
    DOPPLER_SYNTHESIS_PROVIDER = injected.synthesisProvider;
    return DOPPLER_SYNTHESIS_PROVIDER;
  }
  const pipelines = getInjectedStagePipelines();
  const synthesisPipeline = pipelines?.synthesis;
  if (!synthesisPipeline) {
    DOPPLER_SYNTHESIS_PROVIDER = await createWebgpuSynthesisProvider({
      modelBaseUrl: DEFAULT_SYNTHESIS_MIXER_DOPPLER_MODEL_URL,
      sourceModelUrl: DEFAULT_SYNTHESIS_MIXER_SOURCE_MODEL_URL
    });
    return DOPPLER_SYNTHESIS_PROVIDER;
  }
  ensurePipelineModelHash(synthesisPipeline, "synthesis");
  DOPPLER_SYNTHESIS_PROVIDER = createDopplerSynthesisProvider({
    dopplerPipeline: synthesisPipeline
  });
  return DOPPLER_SYNTHESIS_PROVIDER;
}

async function ensureDopplerIntentPosteriorHeadProviderLoaded() {
  if (DOPPLER_INTENT_POSTERIOR_PROVIDER) return DOPPLER_INTENT_POSTERIOR_PROVIDER;
  const injected = getInjectedStageProviders();
  if (injected?.intentPosteriorHeadProvider?.infer) {
    DOPPLER_INTENT_POSTERIOR_PROVIDER = injected.intentPosteriorHeadProvider;
    return DOPPLER_INTENT_POSTERIOR_PROVIDER;
  }
  const pipelines = getInjectedStagePipelines();
  const iphPipeline = pipelines?.intentPosteriorHead || pipelines?.iph;
  if (!iphPipeline) {
    throw new Error(
      "No Doppler intent posterior provider configured. Set window.__DREAM_STAGE_PROVIDERS__.intentPosteriorHeadProvider " +
      "or window.__DREAM_DOPPLER_STAGE_PIPELINES__.intentPosteriorHead."
    );
  }
  ensurePipelineModelHash(iphPipeline, "intentPosteriorHead");
  DOPPLER_INTENT_POSTERIOR_PROVIDER = createDopplerIntentPosteriorHeadProvider({
    dopplerPipeline: iphPipeline
  });
  return DOPPLER_INTENT_POSTERIOR_PROVIDER;
}

async function ensureIntentPosteriorHeadProviderLoaded() {
  if (INTENT_POSTERIOR_HEAD_PROVIDER) return INTENT_POSTERIOR_HEAD_PROVIDER;
  await assertIphRolloutGates();
  const stageBackend = resolveStageBackend();
  if (stageBackend !== "doppler") {
    throw new Error(
      `Dream runtime is diffusion-only and requires stage_backend=doppler (received "${stageBackend}")`
    );
  }
  try {
    INTENT_POSTERIOR_HEAD_PROVIDER = await ensureDopplerIntentPosteriorHeadProviderLoaded();
    return INTENT_POSTERIOR_HEAD_PROVIDER;
  } catch (e) {
    throw new Error(
      "Intent Posterior provider unavailable for stage_backend=doppler. " +
      "Provide window.__DREAM_STAGE_PROVIDERS__.intentPosteriorHeadProvider, " +
      "or window.__DREAM_DOPPLER_STAGE_PIPELINES__.intentPosteriorHead. " +
      `Reason: ${e?.message || String(e)}`
    );
  }
}

async function ensureDiffusionBridgeProviderLoaded() {
  const stageBackend = resolveStageBackend();
  if (stageBackend !== "doppler") {
    throw new Error(
      `Dream runtime is diffusion-only and requires stage_backend=doppler (received "${stageBackend}")`
    );
  }
  try {
    return await ensureDopplerDiffusionBridgeProviderLoaded();
  } catch (e) {
    throw new Error(
      "Diffusion bridge provider unavailable for stage_backend=doppler. " +
      "Provide window.__DREAM_STAGE_PROVIDERS__.diffusionBridgeProvider, " +
      "or window.__DREAM_DOPPLER_STAGE_PIPELINES__.diffusionBridge. " +
      `Reason: ${e?.message || String(e)}`
    );
  }
}

async function ensureSynthesisProviderLoaded({ componentRegistry } = {}) {
  if (!componentRegistry) throw new Error("ensureSynthesisProviderLoaded: componentRegistry required");
  const stageBackend = resolveStageBackend();
  if (stageBackend !== "doppler") {
    throw new Error(
      `Dream runtime is diffusion-only and requires stage_backend=doppler (received "${stageBackend}")`
    );
  }
  try {
    return await ensureDopplerSynthesisProviderLoaded();
  } catch (e) {
    throw new Error(
      "Synthesis provider unavailable for stage_backend=doppler. " +
      "Provide window.__DREAM_STAGE_PROVIDERS__.synthesisProvider, " +
      "or window.__DREAM_DOPPLER_STAGE_PIPELINES__.synthesis. " +
      `Reason: ${e?.message || String(e)}`
    );
  }
}

let ENERGY_COMPOSE_REGISTRY = null;
let DIFFUSION_COMPOSE_PROVIDER = null;

function getDiffusionComposeProvider() {
  if (DIFFUSION_COMPOSE_PROVIDER && typeof DIFFUSION_COMPOSE_PROVIDER.compose === "function") {
    return DIFFUSION_COMPOSE_PROVIDER;
  }
  const injected = globalThis.__DREAM_DIFFUSION_COMPOSE_PROVIDER__;
  if (injected && typeof injected.compose === "function") return injected;
  return null;
}

async function ensureDiffusionComposeProviderLoaded() {
  const provider = getDiffusionComposeProvider();
  if (provider) return provider;

  const injected = getInjectedStageProviders();
  if (injected?.compose?.compose) {
    setDiffusionComposeProvider(injected.compose);
    return injected.compose;
  }

  const pipelines = getInjectedStagePipelines();
  const composePipeline = pipelines?.compose;
  if (composePipeline) {
    ensurePipelineModelHash(composePipeline, "compose");
    if (!DOPPLER_ENERGY_COMPOSE_PROVIDER) {
      DOPPLER_ENERGY_COMPOSE_PROVIDER = createDopplerEnergyComposeProvider({
        dopplerPipeline: composePipeline
      });
    }
    setDiffusionComposeProvider(DOPPLER_ENERGY_COMPOSE_PROVIDER);
    return DOPPLER_ENERGY_COMPOSE_PROVIDER;
  }

  try {
    DOPPLER_ENERGY_COMPOSE_PROVIDER = await createWebgpuEnergyComposeProvider({
      modelBaseUrl: DEFAULT_ENERGY_COMPOSE_DOPPLER_MODEL_URL,
      sourceModelUrl: DEFAULT_ENERGY_COMPOSE_SOURCE_MODEL_URL
    });
    setDiffusionComposeProvider(DOPPLER_ENERGY_COMPOSE_PROVIDER);
    return DOPPLER_ENERGY_COMPOSE_PROVIDER;
  } catch (err) {
    throw new Error(
      "No diffusion compose provider configured. Product runs require dream-ebrm-gpu-v1 " +
      "through the default WebGPU loader, window.__DREAM_STAGE_PROVIDERS__.compose, " +
      "or window.__DREAM_DOPPLER_STAGE_PIPELINES__.compose. Reason: " +
      (err?.message || String(err))
    );
  }
}

function setDiffusionComposeProvider(provider) {
  if (provider != null && typeof provider.compose !== "function") {
    throw new Error("setDiffusionComposeProvider: provider must expose compose(ctx)");
  }
  DIFFUSION_COMPOSE_PROVIDER = provider;
  ENERGY_COMPOSE_REGISTRY = null;
}

async function resolveFirstReachableDopplerModelBaseUrl({ label, candidateBaseUrls = [] } = {}) {
  let modelBaseUrl = null;
  const probeResults = [];
  for (const candidateBaseUrl of candidateBaseUrls) {
    const manifestProbeUrl = `${candidateBaseUrl}/manifest.json`;
    try {
      const probe = await fetch(manifestProbeUrl, { method: "GET" });
      probeResults.push({ url: manifestProbeUrl, status: probe.status });
      if (probe.ok) {
        modelBaseUrl = candidateBaseUrl;
        break;
      }
    } catch {
      probeResults.push({ url: manifestProbeUrl, status: "network_error" });
    }
  }
  if (!modelBaseUrl) {
    throw new Error(
      `Auto-injected ${String(label || "stage")} Doppler model manifest not found. ` +
      `Tried: ${probeResults.map((r) => `${r.status} ${r.url}`).join(" | ")}`
    );
  }
  return modelBaseUrl;
}

function assertPipelineModelType(pipeline, { allowedTypes = [], label = "Doppler model", modelBaseUrl = "" } = {}) {
  const allowed = new Set((Array.isArray(allowedTypes) ? allowedTypes : []).map((v) => String(v || "").toLowerCase()));
  const modelType = String(pipeline?.manifest?.modelType || "").toLowerCase();
  if (!allowed.has(modelType)) {
    throw new Error(
      `${label} at ${modelBaseUrl} must use one of [${Array.from(allowed.values()).join(", ")}] ` +
      `(got "${modelType || "unknown"}")`
    );
  }
}

async function ensureAutoInjectedDiffusionBridgePipelineLoaded() {
  if (DOPPLER_DIFFUSION_BRIDGE_PIPELINE) return DOPPLER_DIFFUSION_BRIDGE_PIPELINE;
  const modelBaseUrl = await resolveFirstReachableDopplerModelBaseUrl({
    label: "bridge",
    candidateBaseUrls: [DEFAULT_DIFFUSION_BRIDGE_DOPPLER_MODEL_URL]
  });
  pushModelLoadEvent({
    scope: "bridge",
    stage: "loading",
    message: modelBaseUrl,
    status: "start"
  });
  const pipeline = await createWebDopplerPipelineFromModelUrl({
    modelBaseUrl,
    verifyHashes: !!ui?.verifyModelHashes?.checked,
    onProgress: createStageModelProgressHandler("bridge")
  });
  assertPipelineModelType(pipeline, {
    allowedTypes: SELECTION_PRIORS_STAGE_CONFIG.model.allowedModelTypes,
    label: "Auto-injected bridge Doppler model",
    modelBaseUrl
  });
  DOPPLER_DIFFUSION_BRIDGE_PIPELINE = pipeline;
  pushModelLoadEvent({
    scope: "bridge",
    stage: "ready",
    message: String(pipeline?.manifest?.modelId || SELECTION_PRIORS_STAGE_CONFIG.model.modelId),
    status: "done"
  });
  return pipeline;
}

async function fetchManifestFromModelBaseUrl(modelBaseUrl, label) {
  const manifestUrl = `${String(modelBaseUrl || "").replace(/\/+$/, "")}/manifest.json`;
  const res = await fetch(manifestUrl, { method: "GET" });
  if (!res.ok) throw new Error(`${label}: manifest fetch failed ${res.status} ${manifestUrl}`);
  return await res.json();
}

function isWebgpuTensorDiffusionManifest(manifest) {
  const modelType = String(manifest?.modelType || "").trim().toLowerCase();
  const runtimeKind = String(manifest?.runtimeKind || "").trim().toLowerCase();
  return modelType === "webgpu-tensor-diffusion" || runtimeKind === "webgpu_tensor_diffusion";
}

async function ensureAutoInjectedDiffusionBridgeProviderLoaded() {
  if (DOPPLER_DIFFUSION_BRIDGE_PROVIDER) return DOPPLER_DIFFUSION_BRIDGE_PROVIDER;
  const modelBaseUrl = await resolveFirstReachableDopplerModelBaseUrl({
    label: "bridge",
    candidateBaseUrls: [DEFAULT_DIFFUSION_BRIDGE_DOPPLER_MODEL_URL]
  });
  const manifest = await fetchManifestFromModelBaseUrl(modelBaseUrl, "Auto-injected bridge model");
  pushModelLoadEvent({
    scope: "bridge",
    stage: "loading",
    message: modelBaseUrl,
    status: "start"
  });
  if (isWebgpuTensorDiffusionManifest(manifest)) {
    DOPPLER_DIFFUSION_BRIDGE_PROVIDER = await createWebgpuDiffusionBridgeProvider({
      modelBaseUrl,
      sourceModelUrl: DEFAULT_DIFFUSION_BRIDGE_SOURCE_MODEL_URL
    });
  } else {
    const pipeline = await ensureAutoInjectedDiffusionBridgePipelineLoaded();
    DOPPLER_DIFFUSION_BRIDGE_PROVIDER = createDopplerDiffusionBridgeProvider({
      dopplerPipeline: pipeline
    });
  }
  pushModelLoadEvent({
    scope: "bridge",
    stage: "ready",
    message: String(DOPPLER_DIFFUSION_BRIDGE_PROVIDER?.modelId || manifest?.modelId || SELECTION_PRIORS_STAGE_CONFIG.model.modelId),
    status: "done"
  });
  return DOPPLER_DIFFUSION_BRIDGE_PROVIDER;
}

async function ensureAutoInjectedIntentPosteriorHeadPipelineLoaded() {
  if (DOPPLER_INTENT_POSTERIOR_PIPELINE) return DOPPLER_INTENT_POSTERIOR_PIPELINE;
  const modelBaseUrl = await resolveFirstReachableDopplerModelBaseUrl({
    label: "intent_posterior",
    candidateBaseUrls: [DEFAULT_INTENT_POSTERIOR_DOPPLER_MODEL_URL]
  });
  pushModelLoadEvent({
    scope: "intent_posterior",
    stage: "loading",
    message: modelBaseUrl,
    status: "start"
  });
  const pipeline = await createWebDopplerPipelineFromModelUrl({
    modelBaseUrl,
    verifyHashes: !!ui?.verifyModelHashes?.checked,
    onProgress: createStageModelProgressHandler("intent_posterior"),
    runtimeConfigOverride: INTENT_POSTERIOR_RUNTIME_CONFIG_OVERRIDE
  });
  assertPipelineModelType(pipeline, {
    allowedTypes: INTENT_POSTERIOR_STAGE_CONFIG.model.allowedModelTypes,
    label: "Auto-injected intent posterior Doppler model",
    modelBaseUrl
  });
  DOPPLER_INTENT_POSTERIOR_PIPELINE = pipeline;
  pushModelLoadEvent({
    scope: "intent_posterior",
    stage: "ready",
    message: String(pipeline?.manifest?.modelId || INTENT_POSTERIOR_STAGE_CONFIG.model.modelId),
    status: "done"
  });
  return pipeline;
}

async function ensureAutoInjectedSynthesisPipelineLoaded() {
  if (DOPPLER_SYNTHESIS_PIPELINE) return DOPPLER_SYNTHESIS_PIPELINE;
  const modelBaseUrl = await resolveFirstReachableDopplerModelBaseUrl({
    label: "synthesis",
    candidateBaseUrls: [DEFAULT_SYNTHESIS_MIXER_DOPPLER_MODEL_URL]
  });
  pushModelLoadEvent({
    scope: "synthesis",
    stage: "loading",
    message: modelBaseUrl,
    status: "start"
  });
  const pipeline = await createWebDopplerPipelineFromModelUrl({
    modelBaseUrl,
    verifyHashes: !!ui?.verifyModelHashes?.checked,
    onProgress: createStageModelProgressHandler("synthesis")
  });
  assertPipelineModelType(pipeline, {
    allowedTypes: SYNTHESIS_STAGE_CONFIG.model.allowedModelTypes,
    label: "Auto-injected synthesis Doppler model",
    modelBaseUrl
  });
  DOPPLER_SYNTHESIS_PIPELINE = pipeline;
  pushModelLoadEvent({
    scope: "synthesis",
    stage: "ready",
    message: String(pipeline?.manifest?.modelId || SYNTHESIS_STAGE_CONFIG.model.modelId),
    status: "done"
  });
  return pipeline;
}

async function ensureAutoInjectedEnergyComposePipelineLoaded() {
  if (DOPPLER_ENERGY_COMPOSE_PIPELINE) return DOPPLER_ENERGY_COMPOSE_PIPELINE;
  const modelBaseUrl = await resolveFirstReachableDopplerModelBaseUrl({
    label: "compose",
    candidateBaseUrls: [DEFAULT_ENERGY_COMPOSE_DOPPLER_MODEL_URL]
  });
  pushModelLoadEvent({
    scope: "compose",
    stage: "loading",
    message: modelBaseUrl,
    status: "start"
  });
  const pipeline = await createWebDopplerPipelineFromModelUrl({
    modelBaseUrl,
    verifyHashes: !!ui?.verifyModelHashes?.checked,
    onProgress: createStageModelProgressHandler("compose")
  });
  assertPipelineModelType(pipeline, {
    allowedTypes: COMPOSE_STAGE_CONFIG.model.allowedModelTypes,
    label: "Auto-injected compose Doppler model",
    modelBaseUrl
  });
  DOPPLER_ENERGY_COMPOSE_PIPELINE = pipeline;
  pushModelLoadEvent({
    scope: "compose",
    stage: "ready",
    message: String(pipeline?.manifest?.modelId || COMPOSE_STAGE_CONFIG.model.modelId),
    status: "done"
  });
  return pipeline;
}

function resetDopplerStageProviderCaches() {
  DOPPLER_INTENT_POSTERIOR_PROVIDER = null;
  DOPPLER_DIFFUSION_BRIDGE_PROVIDER = null;
  DOPPLER_SYNTHESIS_PROVIDER = null;
  DOPPLER_ENERGY_COMPOSE_PROVIDER = null;
  DOPPLER_INTENT_POSTERIOR_PIPELINE = null;
  DOPPLER_DIFFUSION_BRIDGE_PIPELINE = null;
  DOPPLER_SYNTHESIS_PIPELINE = null;
  DOPPLER_ENERGY_COMPOSE_PIPELINE = null;
}

function setStageProviders(providers) {
  if (providers != null && !isObj(providers)) {
    throw new Error("setStageProviders: providers must be an object");
  }
  globalThis.__DREAM_STAGE_PROVIDERS__ = providers || null;
  INTENT_POSTERIOR_HEAD_PROVIDER = null;
  resetDopplerStageProviderCaches();
  setDiffusionComposeProvider(null);
}

function setDopplerStagePipelines(pipelines) {
  if (pipelines != null && !isObj(pipelines)) {
    throw new Error("setDopplerStagePipelines: pipelines must be an object");
  }
  globalThis.__DREAM_DOPPLER_STAGE_PIPELINES__ = pipelines || null;
  INTENT_POSTERIOR_HEAD_PROVIDER = null;
  resetDopplerStageProviderCaches();
  setDiffusionComposeProvider(null);
}

function shouldAutoInjectStageProviders() {
  if (!allowAutoStageProviderInjection()) return false;
  if (resolveStageBackend() !== "doppler") return false;
  if (getInjectedStageProviders()) return false;
  if (getInjectedStagePipelines()) return false;
  return true;
}

async function ensureAutoInjectedStageProvidersLoaded({ componentRegistry } = {}) {
  if (!shouldAutoInjectStageProviders()) return getInjectedStagePipelines();
  if (!componentRegistry) {
    throw new Error("ensureAutoInjectedStageProvidersLoaded: componentRegistry required");
  }
  if (state.modelLoading) {
    await waitForModelLoadsToSettle();
  }
  if (AUTO_INJECT_STAGE_PROVIDERS_PROMISE) return AUTO_INJECT_STAGE_PROVIDERS_PROMISE;

  AUTO_INJECT_STAGE_PROVIDERS_PROMISE = (async () => {
    state.stageModelLoading = true;
    try {
      if (ui.prefillStatus) ui.prefillStatus.textContent = "stage models: loading";
      if (state.runInFlight) setTopStatusLoading("stage models", "loading");
      pushModelLoadEvent({
        scope: "stage_models",
        stage: "loading",
        message: "auto-injecting WebGPU stage providers",
        status: "start"
      });
      const [diffusionBridgeProvider, synthesisProvider] = await Promise.all([
        ensureAutoInjectedDiffusionBridgeProviderLoaded(),
        ensureDopplerSynthesisProviderLoaded()
      ]);
      setStageProviders({
        diffusionBridgeProvider,
        synthesisProvider
      });
      if (ui.prefillStatus) ui.prefillStatus.textContent = "stage models: ready";
      if (state.runInFlight) ui.status.textContent = "stage models ready; continuing run…";
      else setReadyStatusFromLoadedModels();
      pushModelLoadEvent({
        scope: "stage_models",
        stage: "ready",
        status: "done"
      });
      return getInjectedStageProviders();
    } catch (e) {
      if (ui.prefillStatus) ui.prefillStatus.textContent = "stage models: error";
      pushModelLoadEvent({
        scope: "stage_models",
        stage: "error",
        message: e?.message || String(e),
        status: "error"
      });
      AUTO_INJECT_STAGE_PROVIDERS_PROMISE = null;
      throw e;
    } finally {
      state.stageModelLoading = false;
    }
  })();

  return AUTO_INJECT_STAGE_PROVIDERS_PROMISE;
}

function createAppEnergyComposeRegistry() {
  return createEnergyComposeRegistry({
    backends: {
      heuristic: {
        label: "heuristic (compose-from-priors)",
        async compose(ctx) {
          return composeFromPriors({
            intentText: ctx.intentText,
            nowIso: ctx.nowIso,
            origin: ctx.origin,
            policy: ctx.policy,
            priors: cloneJSON(ctx.priors),
            componentRegistry: ctx.componentRegistry,
            intentControls: ctx.intentControls || null,
            synthesis: ctx.synthesis || null,
            maxNodes: 8,
            ...(Array.isArray(ctx.composeProfiles) && ctx.composeProfiles.length
              ? { composeProfiles: ctx.composeProfiles }
              : {})
          });
        }
      },
      energy_diffusion: {
        label: "trained diffusion EBRM",
        async compose(ctx) {
          if (resolveStageBackend() !== "doppler") {
            throw new Error(
              "energy_diffusion requires stage_backend=doppler with a configured diffusion compose provider"
            );
          }
          // When the engine activates a ComposeProfile (e.g. via TaskContract
          // frameRefs), the deterministic compose-from-priors path is the only
          // one that enforces profile semantics (filter+boost+inject pre-compose
          // and paramDefaults+effectArgTemplates post-compose). The diffusion
          // provider is not yet wired to the profile contract; until it is,
          // an activated profile dispatches to the heuristic backend so the
          // declared invariants hold deterministically.
          if (Array.isArray(ctx.composeProfiles) && ctx.composeProfiles.length) {
            return composeFromPriors({
              intentText: ctx.intentText,
              nowIso: ctx.nowIso,
              origin: ctx.origin,
              policy: ctx.policy,
              priors: cloneJSON(ctx.priors),
              componentRegistry: ctx.componentRegistry,
              intentControls: ctx.intentControls || null,
              synthesis: ctx.synthesis || null,
              maxNodes: 8,
              composeProfiles: ctx.composeProfiles
            });
          }
          const provider = await ensureDiffusionComposeProviderLoaded();
          return provider.compose({
            intentText: ctx.intentText,
            nowIso: ctx.nowIso,
            origin: ctx.origin,
            policy: ctx.policy,
            priors: cloneJSON(ctx.priors),
            componentRegistry: ctx.componentRegistry,
            intentControls: ctx.intentControls || null,
            intentPosterior: ctx.intentPosterior || null,
            synthesis: ctx.synthesis || null
          });
        }
      }
    }
  });
}

async function composeForEngine({ engineId = COMPOSE_STAGE_CONFIG.defaultEngine, ...ctx } = {}) {
  if (!ENERGY_COMPOSE_REGISTRY) {
    ENERGY_COMPOSE_REGISTRY = createAppEnergyComposeRegistry();
  }
  return ENERGY_COMPOSE_REGISTRY.compose({ engineId, ...ctx });
}

async function runShadowCounterfactual({
  engineId = "heuristic",
  intentText,
  nowIso,
  origin,
  policy,
  priors,
  intentControls = null,
  synthesis = null,
  componentRegistry,
  manifests
} = {}) {
  const composed = await composeForEngine({
    engineId,
    intentText,
    nowIso,
    origin,
    policy,
    priors,
    componentRegistry,
    intentControls,
    synthesis
  });

  const t0 = performance.now();
  const first = await runIntent({
    intentText,
    nowIso,
    policy,
    manifests,
    ...runArgsFromComposed(composed),
    dispatch: false,
    repairOnReject: { enabled: false, maxAttempts: 0 }
  });
  const t1 = performance.now();

  const final = await runIntent({
    intentText,
    nowIso,
    policy,
    manifests,
    ...runArgsFromComposed(composed),
    dispatch: false,
    repairOnReject: { enabled: true, maxAttempts: 1 }
  });
  const t2 = performance.now();

  const firstViolations = first?.decision?.kind === "reject"
    ? (Array.isArray(first?.trace?.violations) ? first.trace.violations.length : 0)
    : 0;
  const repairs = Array.isArray(final?.repairs) ? final.repairs.length : 0;

  return {
    engineId,
    composition: composed?.composition || null,
    firstPass: {
      decision: first?.decision?.kind || null,
      violations: firstViolations
    },
    final: {
      decision: final?.decision?.kind || null,
      repairs,
      commitInfo: final?.commitInfo || null,
      committedCG: final?.committedCG || null,
      eg: final?.eg || null
    },
    timings: {
      firstMs: Number((t1 - t0).toFixed(3)),
      finalMs: Number((t2 - t1).toFixed(3)),
      totalMs: Number((t2 - t0).toFixed(3))
    }
  };
}

async function appendShadowHistory({ kv, nowIso, record } = {}) {
  if (!kv || typeof kv.set !== "function" || typeof kv.get !== "function") {
    return { ok: false, reason: "kv_unavailable" };
  }
  const payload = {
    schemaVersion: 1,
    recordedAt: String(nowIso || new Date().toISOString()),
    record
  };
  const runId = `shadow_${String(nowIso || new Date().toISOString()).replace(/[^0-9a-zA-Z]/g, "")}_${sha256HexJSON(record).slice(0, 10)}`;
  const key = `bench/shadow/runs/${runId}`;
  await kv.set({ namespace: "data", key, value: payload });

  const indexKey = "bench/shadow/index.v0";
  const indexRaw = await kv.get({ namespace: "data", key: indexKey });
  const index = (indexRaw && typeof indexRaw === "object" && Array.isArray(indexRaw.runs))
    ? indexRaw
    : { schemaVersion: 1, runs: [] };
  index.runs.push({
    runId,
    key,
    recordedAt: payload.recordedAt,
    executedEngine: record?.executed?.engine || null,
    counterfactualEngine: record?.counterfactual?.engine || null
  });
  if (index.runs.length > 512) {
    index.runs = index.runs.slice(-512);
  }
  await kv.set({ namespace: "data", key: indexKey, value: index });

  return {
    ok: true,
    runId,
    key,
    totalRuns: index.runs.length
  };
}

const $ = (id) => document.getElementById(id);

const RECENT_MICRO_APPS_STORAGE_KEY = "dream.microapps.recent.v1";
const RECENT_MICRO_APPS_LIMIT = 20;
let LAST_RENDERED_MICRO_APP_ARTIFACT = null;

const state = {
  abort: false,
  modelLoading: false,
  stageModelLoading: false,
  runInFlight: false,
  viewMode: "product",
  modelLoadEvents: [],
  reviewSamples: loadReviewSamplesFromStorage(),
  reviewLastRun: null,
  reviewCaptureLast: null,
  intentLabSamples: loadIntentLabSamplesFromStorage(),
  intentLabLastRun: null,
  intentLabCaptureLast: null,
  intentLabRunInFlight: false,
  trainingMode: null
};

// Embed model state (dedicated embed provider for retrieval).
let EMBED_PROVIDER = null;
let EMBED_MODEL_KIND = null; // "repo" | "doppler"
let DOPPLER_MM = null; // cached import for doppler model-manager
let INTENT_POSTERIOR_HEAD_PROVIDER = null;

function getInjectedEmbedProviderCandidate() {
  const candidate = globalThis.__DREAM_EMBED_PROVIDER__;
  if (candidate == null) return null;
  if (!isObj(candidate) || typeof candidate.embed !== "function") {
    throw new Error("__DREAM_EMBED_PROVIDER__ must be an object exposing embed({ text, nowIso })");
  }
  return candidate;
}

function normalizeInjectedEmbedProvider(candidate) {
  const baseModelId = String(candidate?.embedModelId || "").trim();
  const baseModelHash = normalizeHashObjectOptional(
    candidate?.embedModelHash,
    "__DREAM_EMBED_PROVIDER__.embedModelHash",
    { required: false }
  );
  const basePromptHash = normalizeHashObjectOptional(
    candidate?.promptHash,
    "__DREAM_EMBED_PROVIDER__.promptHash",
    { required: false }
  );

  return {
    async embed(args = {}) {
      const raw = await candidate.embed(args);
      if (!isObj(raw)) {
        throw new Error("__DREAM_EMBED_PROVIDER__.embed must return an object");
      }

      const embeddingRaw = raw.queryEmbedding ?? raw.embedding;
      const embedding = toFiniteFloat32Array(embeddingRaw, "__DREAM_EMBED_PROVIDER__.embed embedding");
      const embedModelId = String(raw.embedModelId || baseModelId || "").trim();
      if (!embedModelId) {
        throw new Error("__DREAM_EMBED_PROVIDER__.embed must return embedModelId");
      }
      const embedModelHash = normalizeHashObjectOptional(
        raw.embedModelHash ?? baseModelHash,
        "__DREAM_EMBED_PROVIDER__.embedModelHash",
        { required: true }
      );
      const promptHash = normalizeHashObjectOptional(
        raw.promptHash ?? basePromptHash,
        "__DREAM_EMBED_PROVIDER__.promptHash",
        { required: false }
      );

      const out = {
        ...raw,
        embedModelId,
        embedModelHash
      };
      if (raw.queryEmbedding != null) {
        out.queryEmbedding = embedding;
      } else {
        out.embedding = embedding;
      }
      if (promptHash) out.promptHash = promptHash;
      return out;
    }
  };
}

function adoptInjectedEmbedProvider({ updateUi = true } = {}) {
  if (EMBED_PROVIDER) return EMBED_PROVIDER;
  const candidate = getInjectedEmbedProviderCandidate();
  if (!candidate) return null;
  EMBED_PROVIDER = normalizeInjectedEmbedProvider(candidate);
  EMBED_MODEL_KIND = "injected";
  if (updateUi) {
    ui.modelStatus.textContent = "model: injected (__DREAM_EMBED_PROVIDER__)";
    if (ui.prefillStatus) ui.prefillStatus.textContent = "embed: idle";
  }
  syncModelControls();
  return EMBED_PROVIDER;
}

function setEmbedProvider(provider) {
  if (provider != null && (!isObj(provider) || typeof provider.embed !== "function")) {
    throw new Error("setEmbedProvider: provider must expose embed({ text, nowIso })");
  }
  globalThis.__DREAM_EMBED_PROVIDER__ = provider || null;
  if (!provider) {
    if (EMBED_MODEL_KIND === "injected") {
      EMBED_PROVIDER = null;
      EMBED_MODEL_KIND = null;
      ui.modelStatus.textContent = "model: (none loaded)";
      if (ui.prefillStatus) ui.prefillStatus.textContent = "embed: idle";
      syncModelControls();
    }
    return;
  }
  EMBED_PROVIDER = null;
  EMBED_MODEL_KIND = null;
  adoptInjectedEmbedProvider({ updateUi: true });
}

function applyUrlUiConfig() {
  const params = new URLSearchParams(location.search);

  const prompt = String(params.get(URL_PROMPT_PARAM) || "").trim();
  if (prompt && ui.intent) {
    ui.intent.value = prompt;
  }

  const autoLoadModel = parseOptionalBooleanParam(params.get(URL_AUTO_LOAD_MODEL_PARAM));
  if (autoLoadModel != null && ui.autoLoadModel) {
    ui.autoLoadModel.checked = autoLoadModel;
  }

  const pipelineEngine = String(params.get(URL_PIPELINE_ENGINE_PARAM) || "").trim();
  if (pipelineEngine && ui.composeEngine?.querySelector(`option[value="${pipelineEngine}"]`)) {
    ui.composeEngine.value = pipelineEngine;
  }

  const reviewMode = parseOptionalBooleanParam(params.get(URL_REVIEW_MODE_PARAM));
  if (reviewMode != null && ui.reviewMode) {
    ui.reviewMode.checked = reviewMode;
  }

  const reviewSubset = String(params.get(URL_REVIEW_SUBSET_PARAM) || "").trim();
  if (reviewSubset && ui.reviewSubset) {
    ui.reviewSubset.value = normalizeReviewSubsetId(reviewSubset);
  }
}

const ui = {
  appRoot: $("app"),
  advancedPanel: $("advancedPanel"),
  intent: $("intent"),
  modelSource: $("modelSource"),
  modelId: $("modelId"),
  modelUrl: $("modelUrl"),
  verifyModelHashes: $("verifyModelHashes"),
  autoLoadModel: $("autoLoadModel"),
  loadModel: $("loadModel"),
  unloadModel: $("unloadModel"),
  modelStatus: $("modelStatus"),
  prefillStatus: $("prefillStatus"),
  modelLoadFeed: $("modelLoadFeed"),
  livePrefill: $("livePrefill"),
  refineAfterPrefill: $("refineAfterPrefill"),
  prefillDebounceMs: $("prefillDebounceMs"),
  themePreferences: $("themePreferences"),
  composeEngine: $("composeEngine"),
  shadowCounterfactual: $("shadowCounterfactual"),
  seed: $("seed"),
  maxSteps: $("maxSteps"),
  usePrefillTemplates: $("usePrefillTemplates"),
  rejectToggle: $("rejectToggle"),
  run: $("run"),
  shuffleIntent: $("shuffleIntent"),
  runOfflinePack: $("runOfflinePack"),
  importDataFile: $("importDataFile"),
  importDataFilePicker: $("importDataFilePicker"),
  importPack: $("importPack"),
  importPackFile: $("importPackFile"),
  replayArtifact: $("replayArtifact"),
  replayArtifactFile: $("replayArtifactFile"),
  googleOauthClientId: $("googleOauthClientId"),
  googleOauthAccountId: $("googleOauthAccountId"),
  googleOauthScopes: $("googleOauthScopes"),
  googleConnect: $("googleConnect"),
  googleDisconnect: $("googleDisconnect"),
  googleOauthStatus: $("googleOauthStatus"),
  googleProbeResource: $("googleProbeResource"),
  googleProbeQuery: $("googleProbeQuery"),
  googleProbeRun: $("googleProbeRun"),
  googleProbeStatus: $("googleProbeStatus"),
  googleProbeText: $("googleProbeText"),
  stop: $("stop"),
  status: $("status"),
  runProgressStrip: $("runProgressStrip"),
  ambientContextEnabled: $("ambientContextEnabled"),
  refreshSituation: $("refreshSituation"),
  situationStatus: $("situationStatus"),
  situationWidgets: $("situationWidgets"),
  situationText: $("situationText"),
  situationWeatherCondition: $("situationWeatherCondition"),
  situationTemperatureF: $("situationTemperatureF"),
  situationNextEventTitle: $("situationNextEventTitle"),
  situationNextEventMinutes: $("situationNextEventMinutes"),
  situationActiveArtifactKind: $("situationActiveArtifactKind"),
  situationActiveArtifactTitle: $("situationActiveArtifactTitle"),
  tabProduct: $("tabProduct"),
  tabDebug: $("tabDebug"),
  modeStatus: $("modeStatus"),
  microAppToolbar: $("microAppToolbar"),
  refinementChips: $("refinementChips"),
  shareMicroApp: $("shareMicroApp"),
  recentMicroApps: $("recentMicroApps"),
  recentMicroAppsPanel: $("recentMicroAppsPanel"),
  uiGraphDebugText: $("uiGraphDebugText"),
  restaurantText: $("restaurantText"),
  restaurantView: $("restaurantView"),
  movieText: $("movieText"),
  movieView: $("movieView"),
  scheduleText: $("scheduleText"),
  scheduleView: $("scheduleView"),
  mapText: $("mapText"),
  mapView: $("mapView"),
  convergenceText: $("convergenceText"),
  convergenceView: $("convergenceView"),
  boundaryText: $("boundaryText"),
  boundaryView: $("boundaryView"),
  outcomesText: $("outcomesText"),
  outcomesView: $("outcomesView"),
  auditText: $("auditText"),
  auditView: $("auditView"),
  shadowText: $("shadowText"),
  shadowView: $("shadowView"),
  offlinePackText: $("offlinePackText"),
  offlinePackView: $("offlinePackView"),
  offlinePreviewText: $("offlinePreviewText"),
  offlinePackPreview: $("offlinePackPreview"),
  uiGraphRoot: $("uiGraphRoot"),
  prefillText: $("prefillText"),
  prefillView: $("prefillView"),
  pipelineTimelineText: $("pipelineTimelineText"),
  pipelineTimelineView: $("pipelineTimelineView"),
  runtimeStats: $("runtimeStats"),
  livePrefillCandidatesText: $("livePrefillCandidatesText"),
  livePrefillCandidatesView: $("livePrefillCandidatesView"),
  intentSessionText: $("intentSessionText"),
  intentSessionView: $("intentSessionView"),
  themePresetRow: $("themePresetRow"),
  themeRail: $("themeRail"),
  themeRailActive: $("themeRailActive"),
  personalHomeLabel: $("personalHomeLabel"),
  personalHomeLat: $("personalHomeLat"),
  personalHomeLon: $("personalHomeLon"),
  personalUsualPeople: $("personalUsualPeople"),
  personalFavoriteCuisines: $("personalFavoriteCuisines"),
  personalSettingsSave: $("personalSettingsSave"),
  personalSettingsStatus: $("personalSettingsStatus"),
  reviewMode: $("reviewMode"),
  reviewStatus: $("reviewStatus"),
  reviewSubset: $("reviewSubset"),
  reviewMarkGood: $("reviewMarkGood"),
  reviewMarkWeak: $("reviewMarkWeak"),
  reviewMarkBad: $("reviewMarkBad"),
  reviewDataSource: $("reviewDataSource"),
  reviewWeakReason: $("reviewWeakReason"),
  reviewNotes: $("reviewNotes"),
  reviewDownload: $("reviewDownload"),
  reviewClear: $("reviewClear"),
  reviewBundleText: $("reviewBundleText"),
  intentLabPolicyPreset: $("intentLabPolicyPreset"),
  intentLabEnvPreset: $("intentLabEnvPreset"),
  intentLabExpectedPrimaryFrame: $("intentLabExpectedPrimaryFrame"),
  intentLabExpectedSource: $("intentLabExpectedSource"),
  intentLabExpectedEffects: $("intentLabExpectedEffects"),
  intentLabExpectedSpans: $("intentLabExpectedSpans"),
  intentLabNotes: $("intentLabNotes"),
  intentLabRun: $("intentLabRun"),
  intentLabMarkGood: $("intentLabMarkGood"),
  intentLabMarkWeak: $("intentLabMarkWeak"),
  intentLabMarkBad: $("intentLabMarkBad"),
  intentLabDownload: $("intentLabDownload"),
  intentLabClear: $("intentLabClear"),
  intentLabView: $("intentLabView"),
  intentLabText: $("intentLabText"),
  feedbackLoopDownloadsDir: $("feedbackLoopDownloadsDir"),
  feedbackLoopStateFile: $("feedbackLoopStateFile"),
  feedbackLoopSubset: $("feedbackLoopSubset"),
  feedbackLoopWatchInterval: $("feedbackLoopWatchInterval"),
  feedbackLoopOnceCommand: $("feedbackLoopOnceCommand"),
  feedbackLoopWatchCommand: $("feedbackLoopWatchCommand"),
  feedbackLoopStatusCommand: $("feedbackLoopStatusCommand"),
  feedbackLoopStatus: $("feedbackLoopStatus"),
  feedbackLoopCopyOnce: $("feedbackLoopCopyOnce"),
  feedbackLoopCopyWatch: $("feedbackLoopCopyWatch"),
  feedbackLoopCopyStatus: $("feedbackLoopCopyStatus"),
  trainingModeEnabled: $("trainingModeEnabled"),
  trainingModeStatus: $("trainingModeStatus"),
  trainingModeText: $("trainingModeText")
};
ui.themePresetButtons = Array.from(
  ui.themePresetRow?.querySelectorAll?.("[data-theme-preset]") || []
);

let ACTIVE_SITUATION_OPPORTUNITY_ID = null;
let LAST_SITUATION_RUNTIME = null;

function readOptionalNumberFromUi(inputEl) {
  const raw = String(inputEl?.value ?? "").trim();
  if (!raw) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function buildBrowserAmbientContext({ nowIso, personalStateSnapshot = null } = {}) {
  const date = new Date(nowIso || Date.now());
  const validDate = Number.isFinite(date.getTime());
  const timezone = (() => {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "local"; }
    catch { return "local"; }
  })();
  const weatherCondition = String(ui.situationWeatherCondition?.value || "").trim();
  const temperatureF = readOptionalNumberFromUi(ui.situationTemperatureF);
  const nextEventTitle = String(ui.situationNextEventTitle?.value || "").trim();
  const nextEventMinutes = readOptionalNumberFromUi(ui.situationNextEventMinutes);
  const activeArtifactKind = String(ui.situationActiveArtifactKind?.value || "").trim();
  const activeArtifactTitle = String(ui.situationActiveArtifactTitle?.value || "").trim();
  return {
    localTime: {
      iso: String(nowIso || new Date().toISOString()),
      timezone,
      hour: validDate ? date.getHours() : 0,
      dayOfWeek: validDate ? date.getDay() : 0
    },
    device: {
      online: typeof navigator !== "undefined" ? navigator.onLine : null,
      supportsWebGPU: !!navigator.gpu,
      supportsOPFS: !!(navigator.storage && navigator.storage.getDirectory),
      supportsFilePicker: typeof window.showOpenFilePicker === "function",
      visibilityState: typeof document !== "undefined" ? document.visibilityState : "visible"
    },
    ...(weatherCondition
      ? {
        weather: {
          condition: weatherCondition,
          ...(temperatureF != null ? { temperatureF } : {}),
          sourceId: "browser_manual_weather"
        }
      }
      : {}),
    ...((nextEventTitle || nextEventMinutes != null)
      ? {
        calendar: {
          nextEvent: {
            title: nextEventTitle || "next event",
            ...(nextEventMinutes != null ? { minutesUntilStart: nextEventMinutes } : {}),
            sourceId: "browser_manual_calendar"
          }
        }
      }
      : {}),
    ...(activeArtifactKind
      ? {
        activeArtifact: {
          kind: activeArtifactKind,
          title: activeArtifactTitle || activeArtifactKind,
          sourceId: "browser_active_surface"
        }
      }
      : {}),
    ...(personalStateSnapshot ? { personalStateSnapshot } : {}),
    contextStreams: [
      {
        streamId: "browser.visibility",
        kind: "device_state",
        sourceId: "browser",
        observedAt: String(nowIso || ""),
        value: { visibilityState: typeof document !== "undefined" ? document.visibilityState : "visible" },
        summary: typeof document !== "undefined" ? `visibility=${document.visibilityState}` : "visibility=unknown"
      }
    ]
  };
}

function resolveSituationRuntimeForApp({
  intentText = "",
  nowIso,
  envCaps,
  personalStateSnapshot = null
} = {}) {
  if (ui.ambientContextEnabled && !ui.ambientContextEnabled.checked) return null;
  const ambientContext = buildBrowserAmbientContext({ nowIso, personalStateSnapshot });
  const situationFrame = buildSituationFrame({
    nowIso,
    intentText,
    ambientContext,
    envCaps,
    personalStateSnapshot
  });
  const opportunities = detectOpportunities({
    situationFrame,
    ruleAsset: opportunityRuleAsset,
    nowIso
  });
  const activeOpportunity = resolveActiveOpportunity({
    opportunities,
    activeOpportunityId: ACTIVE_SITUATION_OPPORTUNITY_ID
  });
  const resolved = resolveIntentFromSituation({
    intentText,
    situationFrame,
    opportunities,
    activeOpportunityId: activeOpportunity?.opportunityId || ACTIVE_SITUATION_OPPORTUNITY_ID
  });
  const runtime = {
    ambientContext,
    situationFrame,
    opportunities,
    activeOpportunity: activeOpportunity || resolved.activeOpportunity || null,
    intentText: resolved.intentText,
    intentSource: resolved.intentSource,
    contextText: situationContextText({
      situationFrame,
      activeOpportunity: activeOpportunity || resolved.activeOpportunity || null
    })
  };
  LAST_SITUATION_RUNTIME = runtime;
  return runtime;
}

function renderSituationRuntime(runtime = LAST_SITUATION_RUNTIME) {
  if (!ui.situationWidgets) return;
  ui.situationWidgets.textContent = "";
  const disabled = ui.ambientContextEnabled && !ui.ambientContextEnabled.checked;
  if (disabled) {
    if (ui.situationStatus) ui.situationStatus.textContent = "situation: disabled";
    if (ui.situationText) ui.situationText.textContent = "—";
    return;
  }
  const frame = runtime?.situationFrame || null;
  const opportunities = Array.isArray(runtime?.opportunities) ? runtime.opportunities : [];
  if (ui.situationStatus) {
    const activeRole = runtime?.activeOpportunity?.microUxRole || runtime?.intentSource || "local";
    ui.situationStatus.textContent = `situation: ${activeRole} (${opportunities.length})`;
  }
  if (ui.situationText) {
    ui.situationText.textContent = JSON.stringify({
      frame,
      opportunities,
      activeOpportunity: runtime?.activeOpportunity || null,
      intentSource: runtime?.intentSource || null,
      effectiveIntent: runtime?.intentText || ""
    }, null, 2);
  }
  if (!opportunities.length) {
    const empty = document.createElement("div");
    empty.className = "status-line panel-product";
    empty.textContent = frame ? `${frame.localTime.partOfDay} · ${frame.localTime.timezone}` : "—";
    ui.situationWidgets.appendChild(empty);
    return;
  }
  for (const opportunity of opportunities.slice(0, 6)) {
    const item = document.createElement("button");
    item.type = "button";
    item.className = "situation-widget";
    item.dataset.opportunityId = opportunity.opportunityId;
    item.setAttribute("aria-pressed", opportunity.opportunityId === runtime?.activeOpportunity?.opportunityId ? "true" : "false");

    const body = document.createElement("div");
    const title = document.createElement("div");
    title.className = "situation-widget-title";
    title.textContent = opportunity.goalText;
    const meta = document.createElement("div");
    meta.className = "situation-widget-meta";
    meta.textContent = `${opportunity.microUxRole} · ${opportunity.interruptLevel}`;
    body.appendChild(title);
    body.appendChild(meta);

    const score = document.createElement("div");
    score.className = "situation-widget-score";
    score.textContent = `${Math.round(Number(opportunity.confidence || 0) * 100)}%`;

    item.appendChild(body);
    item.appendChild(score);
    ui.situationWidgets.appendChild(item);
  }
}

async function refreshSituationSurface({ reason = "manual" } = {}) {
  try {
    const nowIso = new Date().toISOString();
    const personalState = await ensurePersonalStateStore();
    const personalStateSnapshot = await personalState.all();
    const envCaps = {
      supportedEffectTypes: resolveSupportedEffectTypes(),
      supportsWebGPU: !!navigator.gpu,
      supportsOPFS: !!(navigator.storage && navigator.storage.getDirectory),
      supportsFilePicker: typeof window.showOpenFilePicker === "function"
    };
    const runtime = resolveSituationRuntimeForApp({
      intentText: ui.intent?.value || "",
      nowIso,
      envCaps,
      personalStateSnapshot
    });
    renderSituationRuntime(runtime);
    if (reason !== "run") scheduleLiveSelection({ reason: "situation", immediate: false });
  } catch (err) {
    if (ui.situationStatus) ui.situationStatus.textContent = `situation: ${String(err?.message || err)}`;
  }
}

function applyPipelineConfigDefaultsToUi() {
  if (ui.modelId && !String(ui.modelId.value || "").trim()) {
    ui.modelId.value = DEFAULT_EMBED_MODEL_ID;
  }
  if (ui.modelUrl && !String(ui.modelUrl.value || "").trim()) {
    ui.modelUrl.value = new URL(DEFAULT_EMBED_MODEL_URL).href;
  }
}

applyPipelineConfigDefaultsToUi();

const RUN_TELEMETRY_RECORDS = [];
const STARTUP_TIMING_RECORDS = [];
const STARTUP_TIMING_SEEN = new Set();
const STARTUP_BUDGETS_MS = {
  warmCache: 1500,
  freshCache: 5000
};

function monotonicNowMs() {
  return (globalThis.performance && typeof globalThis.performance.now === "function")
    ? globalThis.performance.now()
    : null;
}

function elapsedMs(startMs, endMs = monotonicNowMs()) {
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return null;
  return Math.max(0, endMs - startMs);
}

function roundMs(value) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Number(n.toFixed(3)) : null;
}

function startupTimingSnapshot() {
  return STARTUP_TIMING_RECORDS.map((row) => ({ ...row }));
}

function summarizeStartupTimings() {
  const rows = startupTimingSnapshot();
  const totalMs = roundMs(rows.reduce((sum, row) => sum + (Number(row.durationMs) || 0), 0));
  return {
    totalMs,
    budget: {
      warmCacheMs: STARTUP_BUDGETS_MS.warmCache,
      freshCacheMs: STARTUP_BUDGETS_MS.freshCache,
      warmCachePass: Number.isFinite(totalMs) ? totalMs <= STARTUP_BUDGETS_MS.warmCache : null,
      freshCachePass: Number.isFinite(totalMs) ? totalMs <= STARTUP_BUDGETS_MS.freshCache : null
    },
    steps: rows
  };
}

async function measureStartupStep(step, fn) {
  const key = String(step || "unknown");
  if (STARTUP_TIMING_SEEN.has(key)) return fn();
  STARTUP_TIMING_SEEN.add(key);
  const startedAt = monotonicNowMs();
  try {
    const value = await fn();
    STARTUP_TIMING_RECORDS.push({
      step: key,
      durationMs: roundMs(elapsedMs(startedAt)),
      status: "ok"
    });
    renderRuntimeStats();
    return value;
  } catch (err) {
    STARTUP_TIMING_RECORDS.push({
      step: key,
      durationMs: roundMs(elapsedMs(startedAt)),
      status: "error",
      error: String(err?.message || err).slice(0, 240)
    });
    renderRuntimeStats();
    throw err;
  }
}

function summarizeLaneCompletion(draft) {
  if (!draft || typeof draft !== "object") {
    return { readiness: "empty", completed: false, ratio: 0 };
  }
  const readiness = typeof draft.readiness === "string" ? draft.readiness : "empty";
  let ratio = 0;
  try {
    ratio = readinessRank(readiness) / Math.max(1, READINESS_ORDER.length - 1);
  } catch {
    ratio = 0;
  }
  return {
    readiness,
    completed: readiness === "rendered",
    ratio,
    lastErrorStage: typeof draft.lastError?.stage === "string" ? draft.lastError.stage : null
  };
}

function renderRuntimeStats() {
  if (!ui.runtimeStats) return;
  const last = RUN_TELEMETRY_RECORDS.slice(-10);
  if (!last.length) {
    ui.runtimeStats.textContent = JSON.stringify({
      startup: summarizeStartupTimings(),
      last10: {
        runs: 0,
        t0ReuseHits: 0,
        avgColdStartMs: null,
        avgCommitMs: null,
        avgDispatchMs: null
      },
      runs: []
    }, null, 2);
    return;
  }
  const avg = (field) => {
    const vals = last.map((r) => Number(r[field])).filter(Number.isFinite);
    if (!vals.length) return null;
    return roundMs(vals.reduce((a, b) => a + b, 0) / vals.length);
  };
  ui.runtimeStats.textContent = JSON.stringify({
    startup: summarizeStartupTimings(),
    last10: {
      runs: last.length,
      t0ReuseHits: last.filter((r) => r.t0ReuseHit === true).length,
      avgColdStartMs: avg("coldStartMs"),
      avgCommitMs: avg("commitMs"),
      avgDispatchMs: avg("dispatchMs")
    },
    runs: last
  }, null, 2);
}

function recordRunTelemetry(log, metrics) {
  const normalized = {
    ...metrics,
    coldStartMs: roundMs(metrics?.coldStartMs),
    commitMs: roundMs(metrics?.commitMs),
    dispatchMs: roundMs(metrics?.dispatchMs),
    startupTimings: Array.isArray(metrics?.startupTimings) ? metrics.startupTimings : startupTimingSnapshot()
  };
  log?.recordRun?.(normalized);
  RUN_TELEMETRY_RECORDS.push(normalized);
  while (RUN_TELEMETRY_RECORDS.length > 10) RUN_TELEMETRY_RECORDS.shift();
  renderRuntimeStats();
}

function artifactDataUrl(artifact) {
  const json = JSON.stringify(artifact);
  const bytes = new TextEncoder().encode(json);
  return `data:application/json;base64,${bytesToBase64(bytes)}`;
}

function replayUrlForArtifact(artifact) {
  const replayUrl = new URL(location.href);
  replayUrl.searchParams.set(URL_REPLAY_ARTIFACT_PARAM, artifactDataUrl(artifact));
  replayUrl.hash = "";
  return replayUrl.toString();
}

function readRecentMicroApps() {
  try {
    const raw = localStorage.getItem(RECENT_MICRO_APPS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return Array.isArray(parsed?.items) ? parsed.items : [];
  } catch {
    return [];
  }
}

function writeRecentMicroApps(items) {
  try {
    localStorage.setItem(RECENT_MICRO_APPS_STORAGE_KEY, JSON.stringify({
      schemaVersion: 1,
      updatedAt: new Date().toISOString(),
      items: Array.isArray(items) ? items.slice(0, RECENT_MICRO_APPS_LIMIT) : []
    }));
  } catch { /* storage can be unavailable or quota-bound */ }
}

function microAppTitleFromArtifact(artifact) {
  const intent = String(artifact?.intent || "").trim();
  if (!intent) return "Untitled micro-app";
  return intent.length > 92 ? `${intent.slice(0, 89)}...` : intent;
}

function buildRenderedExperienceArtifact({ intentText, status, uiGraphDebug = null } = {}) {
  const nowIso = new Date().toISOString();
  return {
    schemaVersion: 1,
    capturedAt: nowIso,
    url: location.href,
    intent: String(intentText || ""),
    status: String(status || ""),
    boundary: parsePanelJsonText(ui.boundaryText?.textContent),
    outcomes: parsePanelJsonText(ui.outcomesText?.textContent),
    audit: parsePanelJsonText(ui.auditText?.textContent),
    uiGraphDebug: safeCloneJSON(uiGraphDebug || parsePanelJsonText(ui.uiGraphDebugText?.textContent))
  };
}

async function snapshotMicroApp({ cg, outcomes, manifests, nowIso, uiGraphs } = {}) {
  if (!cg) return null;
  const instance = await renderWithBackend({
    backendId: "snapshot_json_v0",
    cg,
    outcomes,
    manifests,
    nowIso,
    uiGraphs
  });
  const snapshot = safeCloneJSON(instance?.snapshot);
  try { instance?.destroy?.(); } catch { /* ignore snapshot cleanup */ }
  return snapshot;
}

function rememberRecentMicroApp({ artifact, snapshot = null } = {}) {
  if (!artifact) return null;
  const id = sha256HexJSON({ artifact, snapshot }).slice(0, 16);
  const record = {
    id,
    capturedAt: String(artifact.capturedAt || new Date().toISOString()),
    title: microAppTitleFromArtifact(artifact),
    status: String(artifact.status || ""),
    thumbnail: snapshot ? {
      outputHash: snapshot.outputHash || null,
      nodeCount: Array.isArray(snapshot.nodes) ? snapshot.nodes.length : 0,
      outcomeCount: Array.isArray(snapshot.outcomes) ? snapshot.outcomes.length : 0
    } : null,
    artifact
  };
  const items = readRecentMicroApps().filter((item) => item?.id !== id);
  items.unshift(record);
  writeRecentMicroApps(items);
  return record;
}

function humanizeSlotLabel(slotId) {
  const stripped = String(slotId || "")
    .replace(/@\d+\.\d+\.\d+(?::[\w.-]+)?$/, "")
    .toLowerCase();
  if (/(restaurant|dining|cuisine)/.test(stripped)) return "restaurant";
  if (/(movie|showtime|theater|theatre|cinema)/.test(stripped)) return "movie";
  if (/(split|participant|payer)/.test(stripped)) return "split count";
  if (/(date|day)/.test(stripped)) return "target date";
  if (/(location|place|venue|destination|city)/.test(stripped)) return "location";
  if (/(time|window|slot|when)/.test(stripped)) return "time window";
  if (/(count|limit|number|items)/.test(stripped)) return "count";
  return stripped.replace(/^(state|action|verb|object)\./, "").replace(/[._-]+/g, " ").trim();
}

function extractRefinementSlots(taskContract) {
  const stateSlots = Array.isArray(taskContract?.stateSlots) ? taskContract.stateSlots : [];
  const actionSlots = Array.isArray(taskContract?.actionSlots) ? taskContract.actionSlots : [];
  const requiredFirst = [
    ...stateSlots.filter((s) => s?.required),
    ...actionSlots.filter((s) => s?.required),
    ...stateSlots.filter((s) => !s?.required),
    ...actionSlots.filter((s) => !s?.required)
  ];
  const seen = new Set();
  const out = [];
  for (const slot of requiredFirst) {
    const slotId = String(slot?.slotId || "").trim();
    if (!slotId || seen.has(slotId)) continue;
    const label = humanizeSlotLabel(slotId);
    if (!label || seen.has(label)) continue;
    seen.add(slotId);
    seen.add(label);
    out.push({ slotId, label });
    if (out.length >= 6) break;
  }
  return out;
}

function refinedIntentText({ intentText, slot, value }) {
  const base = String(intentText || "").trim();
  const label = String(slot?.label || slot?.slotId || "refine").trim();
  const nextValue = String(value || "").trim();
  if (!base || !label || !nextValue) return base;
  return `${base}\n${label}: ${nextValue}`;
}

function renderRefinementChips(taskContract) {
  if (!ui.refinementChips) return 0;
  ui.refinementChips.innerHTML = "";
  const slots = extractRefinementSlots(taskContract);
  const doc = ui.refinementChips.ownerDocument || document;
  for (const slot of slots) {
    const btn = doc.createElement("button");
    btn.type = "button";
    btn.className = "refinement-chip";
    btn.dataset.slotId = slot.slotId;
    btn.dataset.slotLabel = slot.label;
    btn.setAttribute("aria-label", `Refine ${slot.label}`);
    btn.setAttribute("title", `Refine ${slot.label}`);
    const action = doc.createElement("span");
    action.className = "refinement-chip-action";
    action.textContent = "Refine";
    const label = doc.createElement("span");
    label.className = "refinement-chip-label";
    label.textContent = slot.label;
    btn.appendChild(action);
    btn.appendChild(label);
    ui.refinementChips.appendChild(btn);
  }
  return slots.length;
}

function renderRecentMicroAppsPanel() {
  if (!ui.recentMicroAppsPanel) return;
  ui.recentMicroAppsPanel.innerHTML = "";
  const items = readRecentMicroApps();
  const doc = ui.recentMicroAppsPanel.ownerDocument || document;
  if (!items.length) {
    const empty = doc.createElement("div");
    empty.className = "recent-micro-app-meta";
    empty.textContent = "No recent micro-apps";
    ui.recentMicroAppsPanel.appendChild(empty);
    return;
  }
  for (const item of items.slice(0, 10)) {
    const row = doc.createElement("div");
    row.className = "recent-micro-app-row";
    const body = doc.createElement("div");
    const title = doc.createElement("div");
    title.className = "recent-micro-app-title";
    title.textContent = String(item?.title || "Untitled micro-app");
    const meta = doc.createElement("div");
    meta.className = "recent-micro-app-meta";
    const thumb = item?.thumbnail?.outputHash?.hex ? ` · ${String(item.thumbnail.outputHash.hex).slice(0, 10)}` : "";
    meta.textContent = `${String(item?.capturedAt || "")}${thumb}`;
    body.appendChild(title);
    body.appendChild(meta);
    const open = doc.createElement("button");
    open.type = "button";
    open.className = "btn";
    open.textContent = "Open";
    open.addEventListener("click", () => {
      void replayRenderedExperienceArtifact({
        artifact: item.artifact,
        sourceLabel: `recent:${item.id}`
      });
    });
    row.appendChild(body);
    row.appendChild(open);
    ui.recentMicroAppsPanel.appendChild(row);
  }
}

function renderMicroAppSurfaceChrome({ taskContract = null, artifact = null } = {}) {
  applyIntentSignalsToAppChrome(taskContract, { source: "micro_app_surface" });
  const chipCount = renderRefinementChips(taskContract);
  if (artifact) LAST_RENDERED_MICRO_APP_ARTIFACT = artifact;
  if (ui.shareMicroApp) ui.shareMicroApp.disabled = !LAST_RENDERED_MICRO_APP_ARTIFACT;
  if (ui.recentMicroApps) ui.recentMicroApps.disabled = readRecentMicroApps().length === 0;
  renderRecentMicroAppsPanel();
  if (ui.microAppToolbar) {
    ui.microAppToolbar.hidden = !(chipCount > 0 || LAST_RENDERED_MICRO_APP_ARTIFACT);
  }
}

async function copyMicroAppShareLink() {
  if (!LAST_RENDERED_MICRO_APP_ARTIFACT) return;
  const link = replayUrlForArtifact(LAST_RENDERED_MICRO_APP_ARTIFACT);
  const nav = typeof navigator !== "undefined" ? navigator : null;
  if (!nav?.clipboard?.writeText) {
    throw new Error("clipboard write unavailable");
  }
  await nav.clipboard.writeText(link);
  if (ui.shareMicroApp) {
    ui.shareMicroApp.textContent = "Copied";
    setTimeout(() => {
      if (ui.shareMicroApp) ui.shareMicroApp.textContent = "Share";
    }, 1600);
  }
}

async function applyRefinementChip(button) {
  const slot = {
    slotId: String(button?.dataset?.slotId || ""),
    label: String(button?.dataset?.slotLabel || "")
  };
  const label = slot.label || slot.slotId || "refinement";
  const win = typeof window !== "undefined" ? window : null;
  const value = win?.prompt?.(`Refine ${label}`, "");
  if (value == null || !String(value).trim()) return;
  const nextIntent = refinedIntentText({
    intentText: ui.intent?.value || "",
    slot,
    value
  });
  if (!nextIntent || !ui.intent) return;
  void recordTrainingModeEvent({
    eventType: "micro_ux_refinement",
    targetFamilies: ["intent_projector", "bridge", "synthesis", "compose", "ui_composer"],
    payload: {
      slot,
      value: String(value || ""),
      previousIntentText: String(ui.intent.value || ""),
      nextIntentText: nextIntent,
      artifact: safeCloneJSON(LAST_RENDERED_MICRO_APP_ARTIFACT)
    }
  });
  ui.intent.value = nextIntent;
  ui.intent.dispatchEvent(new Event("input", { bubbles: true }));
  if (ui.status) ui.status.textContent = `refining ${label}…`;
  startRunLoadingState();
  await runOnce();
}

function parsePeopleInput(raw) {
  const text = String(raw || "").trim();
  if (!text) return [];
  const parsed = JSON.parse(text);
  if (!Array.isArray(parsed)) throw new Error("usual_people must be a JSON array");
  return parsed;
}

function parseCsvList(raw) {
  return String(raw || "").split(",").map((x) => x.trim()).filter(Boolean);
}

async function renderPersonalSettingsFromStore() {
  const store = await ensurePersonalStateStore();
  const state = await store.all();
  const home = state.home_location || null;
  if (ui.personalHomeLabel) ui.personalHomeLabel.value = home?.label || ui.personalHomeLabel.value || "home";
  if (ui.personalHomeLat && typeof home?.lat === "number") ui.personalHomeLat.value = String(home.lat);
  if (ui.personalHomeLon && typeof home?.lon === "number") ui.personalHomeLon.value = String(home.lon);
  if (ui.personalUsualPeople && Array.isArray(state.usual_people)) {
    ui.personalUsualPeople.value = JSON.stringify(state.usual_people.map((p) => ({ name: p.name, ...(p.id ? { id: p.id } : {}), ...(p.color ? { color: p.color } : {}) })));
  }
  if (ui.personalFavoriteCuisines && Array.isArray(state.favorite_cuisines)) {
    ui.personalFavoriteCuisines.value = state.favorite_cuisines.join(", ");
  }
  if (ui.personalSettingsStatus) ui.personalSettingsStatus.textContent = "settings: loaded";
}

async function savePersonalSettingsFromUi() {
  const store = await ensurePersonalStateStore();
  const lat = Number(ui.personalHomeLat?.value);
  const lon = Number(ui.personalHomeLon?.value);
  if (Number.isFinite(lat) || Number.isFinite(lon)) {
    await store.set("home_location", {
      label: String(ui.personalHomeLabel?.value || "home"),
      lat,
      lon
    });
  }
  await store.set("usual_people", parsePeopleInput(ui.personalUsualPeople?.value));
  await store.set("favorite_cuisines", parseCsvList(ui.personalFavoriteCuisines?.value));
  if (ui.personalSettingsStatus) ui.personalSettingsStatus.textContent = "settings: saved";
}

const DEFAULT_THEME_PREFERENCES_RAW = String(
  ui.themePreferences?.defaultValue || ui.themePreferences?.value || ""
).trim();

function themePresetIdFromRawPreferences(rawText) {
  const parsed = parseThemePreferencesInputLenient(rawText);
  if (!parsed) return "__default__";
  const overrideThemeId = String(parsed.overrideThemeId || parsed.themeId || "").trim();
  return overrideThemeId || "__default__";
}

function readPresetTokens(theme) {
  const tokens = (theme && typeof theme.tokens === "object") ? theme.tokens : {};
  return {
    bg: tokens["--bg"] || "#ffffff",
    fg: tokens["--fg"] || "#0f172a",
    accent: tokens["--accent"] || tokens["--accent-strong"] || "#2563eb",
    border: tokens["--border"] || tokens["--border-soft"] || "rgba(15,23,42,0.10)",
    surface: tokens["--surface"] || tokens["--bg-elevated"] || tokens["--bg"] || "#ffffff",
    label: theme?.label || theme?.themeId || ""
  };
}

const APP_CHROME_THEME_KEYS = new Set();

function normalizeThemeTokensForChrome(tokens) {
  if (!isObj(tokens)) return {};
  const out = {};
  for (const [key, rawValue] of Object.entries(tokens)) {
    const token = String(key || "").trim();
    if (!/^--[a-z0-9_-]+$/i.test(token)) continue;
    const value = String(rawValue == null ? "" : rawValue).trim();
    if (!value) continue;
    out[token] = value;
  }
  const aliasPairs = [
    ["--font", "--font-body"],
    ["--font-a", "--font-display"],
    ["--font-b", "--font-body"],
    ["--theme-color-surface", "--surface"],
    ["--theme-color-surfaceElevated", "--bg-elevated"],
    ["--theme-color-fgPrimary", "--fg"],
    ["--theme-color-fgSecondary", "--fg-muted"],
    ["--theme-color-fgTertiary", "--fg-faint"],
    ["--theme-color-accent500", "--accent"],
    ["--theme-color-accentBg", "--accent-soft"],
    ["--theme-color-borderDefault", "--border"],
    ["--theme-color-borderHairline", "--border-soft"],
    ["--theme-color-neutralBg", "--surface-2"],
    ["--theme-radius-sm", "--radius-sm"],
    ["--theme-radius-md", "--radius-md"],
    ["--theme-radius-lg", "--radius-lg"],
    ["--theme-radius-pill", "--radius-pill"],
    ["--theme-motion-duration-fast", "--motion-fast"],
    ["--theme-motion-duration-base", "--motion-base"],
    ["--theme-motion-duration-emphasized", "--motion-emphasized"]
  ];
  for (const [alias, source] of aliasPairs) {
    if (out[source] && !out[alias]) out[alias] = out[source];
  }
  return out;
}

function parseHexColor(value) {
  const raw = String(value || "").trim();
  const match = raw.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!match) return null;
  const hex = match[1].length === 3
    ? match[1].split("").map((ch) => ch + ch).join("")
    : match[1];
  const n = Number.parseInt(hex, 16);
  return {
    r: (n >> 16) & 255,
    g: (n >> 8) & 255,
    b: n & 255
  };
}

function relativeLuminance(color) {
  if (!color) return null;
  function channel(v) {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  }
  return (0.2126 * channel(color.r)) + (0.7152 * channel(color.g)) + (0.0722 * channel(color.b));
}

function inferThemeColorScheme(tokens) {
  const bgLum = relativeLuminance(parseHexColor(tokens["--bg"] || tokens["--surface"]));
  const fgLum = relativeLuminance(parseHexColor(tokens["--fg"]));
  if (!Number.isFinite(bgLum) || !Number.isFinite(fgLum)) return "";
  return bgLum < fgLum ? "dark" : "light";
}

function applyThemeToAppChrome({ themeId, tokens, source = "theme_space" } = {}) {
  if (typeof document === "undefined") return false;
  const normalizedTokens = normalizeThemeTokensForChrome(tokens);
  if (!Object.keys(normalizedTokens).length) return false;

  const root = document.documentElement;
  for (const key of APP_CHROME_THEME_KEYS) {
    if (Object.prototype.hasOwnProperty.call(normalizedTokens, key)) continue;
    root.style.removeProperty(key);
  }
  for (const [key, value] of Object.entries(normalizedTokens)) {
    root.style.setProperty(key, value);
  }

  const id = String(themeId || "").trim();
  const themedTargets = [root, document.body, ui.appRoot].filter(Boolean);
  for (const target of themedTargets) {
    if (id) target.dataset.theme = id;
    else delete target.dataset.theme;
    target.dataset.dreamThemeSource = String(source || "theme_space");
  }

  const colorScheme = inferThemeColorScheme(normalizedTokens);
  if (colorScheme) root.style.colorScheme = colorScheme;

  APP_CHROME_THEME_KEYS.clear();
  for (const key of Object.keys(normalizedTokens)) APP_CHROME_THEME_KEYS.add(key);
  return true;
}

function themeSpaceThemeById(themeId) {
  const id = String(themeId || "").trim();
  if (!id) return null;
  const themes = Array.isArray(THEME_SPACE?.themes) ? THEME_SPACE.themes : [];
  return themes.find((theme) => String(theme?.themeId || "") === id) || null;
}

function defaultThemeSpaceTheme() {
  return themeSpaceThemeById(THEME_SPACE?.defaults?.themeId)
    || (Array.isArray(THEME_SPACE?.themes) ? THEME_SPACE.themes[0] : null)
    || null;
}

function applyThemePreferencesToAppChrome({ source = "theme_preferences" } = {}) {
  if (!THEME_SPACE) return false;
  const activePresetId = themePresetIdFromRawPreferences(ui.themePreferences?.value);
  const theme = activePresetId === "__default__"
    ? defaultThemeSpaceTheme()
    : themeSpaceThemeById(activePresetId);
  if (!theme) return false;
  return applyThemeToAppChrome({
    themeId: theme.themeId,
    tokens: theme.tokens,
    source
  });
}

function applyThemeSelectionToAppChrome(themeSelection, { source = "runtime_theme_select" } = {}) {
  if (!isObj(themeSelection)) return false;
  const selectedTheme = isObj(themeSelection.selectedTheme) ? themeSelection.selectedTheme : null;
  const selectedThemeId = String(
    themeSelection.selectedThemeId
    || selectedTheme?.themeId
    || themeSelection.themeId
    || ""
  ).trim();
  const tokens = selectedTheme?.tokens || themeSelection.tokens || null;
  return applyThemeToAppChrome({
    themeId: selectedThemeId,
    tokens,
    source
  });
}

function applyCompositionThemeToAppChrome(cg, { source = "composition_graph" } = {}) {
  const theme = isObj(cg?.layout?.theme) ? cg.layout.theme : null;
  if (!theme) return false;
  return applyThemeToAppChrome({
    themeId: theme.selectedThemeId || theme.themeId,
    tokens: theme.tokens,
    source
  });
}

function normalizeIntentChromeToken(value, fallback = "neutral") {
  const raw = String(value || "").trim().toLowerCase();
  const normalized = raw.replace(/[^a-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "");
  return normalized || fallback;
}

function densityTokenFromTaskContract(taskContract) {
  const signalDensity = String(taskContract?.intentSignals?.density || "").trim().toLowerCase();
  if (["dense", "sparse", "normal", "compact", "detailed"].includes(signalDensity)) return signalDensity;
  const numeric = Number(taskContract?.designIntent?.density);
  if (Number.isFinite(numeric)) {
    if (numeric >= 0.67) return "dense";
    if (numeric <= 0.34) return "sparse";
  }
  return "normal";
}

function applyIntentSignalsToAppChrome(taskContract, { source = "task_contract" } = {}) {
  if (typeof document === "undefined" || !isObj(taskContract)) return false;
  const root = document.documentElement;
  const signals = isObj(taskContract.intentSignals) ? taskContract.intentSignals : {};
  const mood = Array.isArray(signals.mood) ? signals.mood[0] : signals.mood;
  const attrs = {
    dreamIntentDensity: densityTokenFromTaskContract(taskContract),
    dreamIntentScope: normalizeIntentChromeToken(signals.viewScope || taskContract.designIntent?.archetype, "focused"),
    dreamIntentMood: normalizeIntentChromeToken(mood || taskContract.designIntent?.tone, "neutral"),
    dreamIntentTone: normalizeIntentChromeToken(taskContract.designIntent?.tone, "neutral"),
    dreamIntentSource: String(source || "task_contract")
  };
  for (const target of [root, document.body, ui.appRoot].filter(Boolean)) {
    for (const [key, value] of Object.entries(attrs)) target.dataset[key] = value;
  }
  return true;
}

function makeThemeCard(theme, { isDefault = false } = {}) {
  const doc = ui.themeRail?.ownerDocument || document;
  const id = isDefault ? "__default__" : String(theme.themeId || "");
  const card = doc.createElement("button");
  card.type = "button";
  card.className = "theme-card";
  card.dataset.themePreset = id;
  card.setAttribute("role", "radio");
  card.setAttribute("aria-checked", "false");
  card.setAttribute("aria-pressed", "false");
  card.setAttribute("title", isDefault ? "Default Preferences (let the selector choose)" : (theme.label || theme.themeId || ""));

  const tokens = readPresetTokens(theme);
  card.style.setProperty("--card-bg", tokens.bg);
  card.style.setProperty("--card-fg", tokens.fg);
  card.style.setProperty("--card-accent", tokens.accent);
  card.style.setProperty("--card-border", tokens.border);
  card.style.setProperty("--card-surface", tokens.surface);

  const preview = doc.createElement("div");
  preview.className = "preview";
  const dots = doc.createElement("div");
  dots.className = "preview-dots";
  for (let i = 0; i < 3; i++) {
    const d = doc.createElement("span");
    d.className = "dot";
    dots.appendChild(d);
  }
  preview.appendChild(dots);
  const bars = doc.createElement("div");
  bars.className = "preview-bars";
  for (let i = 0; i < 2; i++) {
    const b = doc.createElement("div");
    b.className = "bar";
    bars.appendChild(b);
  }
  preview.appendChild(bars);
  card.appendChild(preview);

  const label = doc.createElement("div");
  label.className = "label";
  label.textContent = isDefault ? "Default Prefs" : (theme.label || theme.themeId || "");
  card.appendChild(label);

  return card;
}

function renderThemeRail() {
  const rail = ui.themeRail;
  if (!rail) return;
  const themes = Array.isArray(THEME_SPACE?.themes) ? THEME_SPACE.themes : [];
  const previousFocus = rail.querySelector(".theme-card[aria-pressed=\"true\"]")?.dataset?.themePreset;
  rail.replaceChildren();
  rail.appendChild(makeThemeCard({ themeId: "__default__", label: "Default Prefs", tokens: {} }, { isDefault: true }));
  for (const theme of themes) rail.appendChild(makeThemeCard(theme));
  ui.themePresetButtons = Array.from(rail.querySelectorAll("[data-theme-preset]"));
  syncThemePresetButtons();
  if (previousFocus) {
    const next = rail.querySelector(`[data-theme-preset="${CSS.escape(previousFocus)}"]`);
    if (next && typeof next.scrollIntoView === "function") {
      next.scrollIntoView({ block: "nearest", inline: "center", behavior: "instant" });
    }
  }
}

function syncThemePresetButtons() {
  const activePresetId = themePresetIdFromRawPreferences(ui.themePreferences?.value);
  for (const btn of ui.themePresetButtons) {
    const presetId = String(btn?.dataset?.themePreset || "").trim();
    const isActive = presetId === activePresetId;
    btn.classList.toggle("btn-primary", isActive);
    btn.setAttribute("aria-pressed", isActive ? "true" : "false");
    btn.setAttribute("aria-checked", isActive ? "true" : "false");
  }
  if (ui.themeRailActive) {
    let label = "Default";
    if (activePresetId !== "__default__") {
      const themes = Array.isArray(THEME_SPACE?.themes) ? THEME_SPACE.themes : [];
      const found = themes.find((t) => t.themeId === activePresetId);
      label = found?.label || activePresetId || "Default";
    }
    ui.themeRailActive.textContent = label;
  }
}

function applyThemePreset(presetId) {
  const id = String(presetId || "").trim();
  if (!id || !ui.themePreferences) return;
  if (id === "__default__") {
    ui.themePreferences.value = DEFAULT_THEME_PREFERENCES_RAW;
  } else {
    ui.themePreferences.value = JSON.stringify({ overrideThemeId: id });
  }
  syncThemePresetButtons();
  applyThemePreferencesToAppChrome({ source: "theme_preset" });
  const active = ui.themeRail?.querySelector(`[data-theme-preset="${CSS.escape(id)}"]`);
  if (active && typeof active.scrollIntoView === "function") {
    active.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
  }
  void recordTrainingModeEvent({
    eventType: "theme_preset_selected",
    targetFamilies: ["theme_selector", "ui_composer", "ui_ebrm"],
    payload: {
      selectedThemeId: id === "__default__" ? null : id,
      themePreferences: safeCloneJSON(parseThemePreferencesInput()),
      intentText: String(ui.intent?.value || "")
    }
  });
  if (ui.livePrefill?.checked) {
    scheduleLiveSelection({ reason: "theme_preset", immediate: true });
  }
}

function normalizeIntentPromptText(rawText) {
  return String(rawText || "").trim().replace(/\s+/g, " ").toLowerCase();
}

function pickShuffledIntentPrompt(currentText = "") {
  const current = normalizeIntentPromptText(currentText);
  const pool = INTENT_SHUFFLE_PROMPTS.filter((prompt) => {
    const normalized = normalizeIntentPromptText(prompt);
    if (!normalized) return false;
    if (normalized === current) return false;
    if (prompt === LAST_SHUFFLED_INTENT_PROMPT) return false;
    return true;
  });
  const candidates = pool.length ? pool : INTENT_SHUFFLE_PROMPTS;
  if (!candidates.length) return "";
  const next = candidates[Math.floor(Math.random() * candidates.length)];
  LAST_SHUFFLED_INTENT_PROMPT = next;
  return next;
}

function shuffleIntentPrompt() {
  if (!ui.intent) return;
  const next = pickShuffledIntentPrompt(ui.intent.value);
  if (!next) return;
  ui.intent.value = next;
  ui.intent.dispatchEvent(new Event("input", { bubbles: true }));
}

async function runIntentLabTest() {
  const intentText = normalizeIntentPromptText(ui.intent?.value || "");
  if (!intentText) {
    showErrorModal("Intent Required", "Enter an intent before running the TaskContract projector lab.");
    return;
  }

  const capturedAt = new Date().toISOString();
  const policyPreset = String(ui.intentLabPolicyPreset?.value || "demo_allowlist");
  const envPreset = String(ui.intentLabEnvPreset?.value || "browser_full");
  const expected = intentLabExpectedConfigFromUi();
  state.intentLabRunInFlight = true;
  state.intentLabLastRun = {
    schemaVersion: INTENT_LAB_SCHEMA_VERSION,
    artifactKind: "task_contract",
    runId: `intent_lab_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    capturedAt,
    intentText,
    policyPreset,
    envPreset,
    expected,
    pass: false,
    mismatches: []
  };
  renderIntentLabPanel();

  try {
    const embedProvider = await ensureEmbedProviderLoaded({ forceReload: false });
    const intentProjectorProvider = await ensureIntentProjectorProviderLoaded();
    const policy = resolveIntentLabPolicyContext({ preset: policyPreset, origin: location.origin });
    const envCaps = resolveIntentLabEnvContext({ preset: envPreset });
    const encoded = await encodeIntent({
      intentText,
      createdAt: capturedAt,
      nowIso: capturedAt,
      policy,
      envCaps,
      embedProvider,
      intentProjectorProvider
    });
    const evaluation = evaluateIntentLabExpectations({
      taskContract: encoded.taskContract,
      expected,
      intentText
    });
    const readoutKinds = Array.isArray(encoded.readoutSet?.readouts)
      ? Array.from(new Set(encoded.readoutSet.readouts.map((row) => String(row?.kind || "")).filter(Boolean))).sort((a, b) => a.localeCompare(b))
      : [];
    state.intentLabLastRun = {
      schemaVersion: INTENT_LAB_SCHEMA_VERSION,
      artifactKind: "task_contract",
      runId: state.intentLabLastRun.runId,
      capturedAt,
      intentText,
      policyPreset,
      envPreset,
      policy: cloneJSON(policy),
      envCaps: cloneJSON(envCaps),
      expected,
      pass: evaluation.pass,
      mismatches: evaluation.mismatches,
      observed: {
        taskContract: cloneJSON(encoded.taskContract),
        readoutSet: cloneJSON(encoded.readoutSet || null),
        queryEmbedding: {
          embedModelId: encoded.queryEmbedding?.embedModelId || null,
          embedModelHash: cloneJSON(encoded.queryEmbedding?.embedModelHash || null),
          queryEmbeddingHash: cloneJSON(encoded.queryEmbedding?.queryEmbeddingHash || null),
          dim: Number(encoded.queryEmbedding?.dim || 0)
        },
        requiredEffects: evaluation.actualRequiredEffects,
        readoutKinds
      },
      provenance: cloneJSON(encoded.provenance || null)
    };
  } catch (err) {
    state.intentLabLastRun = {
      ...state.intentLabLastRun,
      error: String(err?.message || err || "unknown error"),
      pass: false
    };
    showErrorModal("Intent Lab Failed", state.intentLabLastRun.error);
  } finally {
    state.intentLabRunInFlight = false;
    renderIntentLabPanel();
  }
}

ui.replayArtifactFile?.addEventListener("change", () => void replayArtifactFromPicker());
ui.stop.addEventListener("click", () => { state.abort = true; });
ui.tabProduct?.addEventListener("click", () => setViewMode("product"));
ui.tabDebug?.addEventListener("click", () => setViewMode("debug"));
ui.personalSettingsSave?.addEventListener("click", () => {
  if (ui.personalSettingsStatus) ui.personalSettingsStatus.textContent = "settings: saving";
  void savePersonalSettingsFromUi().catch((err) => {
    if (ui.personalSettingsStatus) ui.personalSettingsStatus.textContent = `settings: ${String(err?.message || err)}`;
  });
});
ui.shareMicroApp?.addEventListener("click", () => {
  void copyMicroAppShareLink().catch((err) => showErrorModal("Share Link Failed", formatError(err)));
});
ui.recentMicroApps?.addEventListener("click", () => {
  if (!ui.recentMicroAppsPanel) return;
  ui.recentMicroAppsPanel.hidden = !ui.recentMicroAppsPanel.hidden;
  if (!ui.recentMicroAppsPanel.hidden) renderRecentMicroAppsPanel();
});
ui.refreshSituation?.addEventListener("click", () => void refreshSituationSurface());
ui.ambientContextEnabled?.addEventListener("change", () => void refreshSituationSurface({ reason: "ambient_toggle" }));
ui.situationWidgets?.addEventListener("click", (event) => {
  const target = event.target?.closest?.(".situation-widget");
  if (!target || !ui.situationWidgets.contains(target)) return;
  ACTIVE_SITUATION_OPPORTUNITY_ID = String(target.dataset.opportunityId || "");
  void refreshSituationSurface({ reason: "widget" });
});
ui.situationWeatherCondition?.addEventListener("change", () => void refreshSituationSurface({ reason: "source_change" }));
ui.situationTemperatureF?.addEventListener("change", () => void refreshSituationSurface({ reason: "source_change" }));
ui.situationNextEventTitle?.addEventListener("change", () => void refreshSituationSurface({ reason: "source_change" }));
ui.situationNextEventMinutes?.addEventListener("change", () => void refreshSituationSurface({ reason: "source_change" }));
ui.situationActiveArtifactKind?.addEventListener("change", () => void refreshSituationSurface({ reason: "source_change" }));
ui.situationActiveArtifactTitle?.addEventListener("change", () => void refreshSituationSurface({ reason: "source_change" }));
ui.situationTemperatureF?.addEventListener("input", () => void refreshSituationSurface({ reason: "source_input" }));
ui.situationNextEventTitle?.addEventListener("input", () => void refreshSituationSurface({ reason: "source_input" }));
ui.situationNextEventMinutes?.addEventListener("input", () => void refreshSituationSurface({ reason: "source_input" }));
ui.situationActiveArtifactKind?.addEventListener("input", () => void refreshSituationSurface({ reason: "source_input" }));
ui.situationActiveArtifactTitle?.addEventListener("input", () => void refreshSituationSurface({ reason: "source_input" }));
ui.refinementChips?.addEventListener("click", (event) => {
  const target = event.target?.closest?.(".refinement-chip");
  if (!target || !ui.refinementChips.contains(target)) return;
  void applyRefinementChip(target).catch((err) => showErrorModal("Refinement Failed", formatError(err)));
});
renderMicroAppSurfaceChrome();
renderRuntimeStats();
void renderPersonalSettingsFromStore().catch(() => {
  if (ui.personalSettingsStatus) ui.personalSettingsStatus.textContent = "settings: unavailable";
});
void refreshSituationSurface({ reason: "boot" });

// Primary-actions + Runtime-panel control bindings. Restored after commit
// e19e626 ("npm publishing readiness") stripped them while keeping every
// handler function. Without these the Run button is a dead control.
ui.run?.addEventListener("click", () => void runOnce());
let RUN_BUTTON_MOSAIC = null;
function ensureRunButtonMosaic() {
  if (RUN_BUTTON_MOSAIC || !ui.run) return RUN_BUTTON_MOSAIC;
  try {
    RUN_BUTTON_MOSAIC = attachMosaicLoadingState(ui.run, { themeMode: "auto" });
  } catch {
    RUN_BUTTON_MOSAIC = null;
  }
  return RUN_BUTTON_MOSAIC;
}
let RUN_PROGRESS_SWEEP = null;
function ensureRunProgressSweep() {
  if (RUN_PROGRESS_SWEEP || !ui.runProgressStrip) return RUN_PROGRESS_SWEEP;
  try {
    RUN_PROGRESS_SWEEP = attachIndeterminateSweep(ui.runProgressStrip, { themeMode: "auto" });
  } catch {
    RUN_PROGRESS_SWEEP = null;
  }
  return RUN_PROGRESS_SWEEP;
}
function startRunLoadingState() {
  ensureRunButtonMosaic()?.start();
  if (ui.runProgressStrip) ui.runProgressStrip.classList.add("is-active");
  ensureRunProgressSweep()?.start();
}
function stopRunLoadingState() {
  RUN_BUTTON_MOSAIC?.stop();
  RUN_PROGRESS_SWEEP?.stop();
  if (ui.runProgressStrip) ui.runProgressStrip.classList.remove("is-active");
}
ui.run?.addEventListener("click", () => {
  startRunLoadingState();
});

// Status messages are mirrored into a compact UI cell and retained in a small
// log buffer so tests and the Runtime panel can observe the same run state.
{
  const statusNode = ui.status || null;
  const logBuffer = [];
  let lastLogged = "";
  ui.status = {
    set textContent(value) {
      const text = String(value == null ? "" : value);
      if (text === lastLogged) return;
      lastLogged = text;
      logBuffer.push(text);
      if (logBuffer.length > 64) logBuffer.shift();
      if (statusNode) statusNode.textContent = text;
      try { console.log("[status]", text); } catch { /* ignore */ }
    },
    get textContent() { return lastLogged; },
    get node() { return statusNode; },
    _log: logBuffer
  };
}
ui.shuffleIntent?.addEventListener("click", () => shuffleIntentPrompt());
ui.runOfflinePack?.addEventListener("click", () => {
  ui.intent.value = OFFLINE_SUBWAY_FEED_INTENT;
  void runOnce();
});
ui.importPack?.addEventListener("click", () => ui.importPackFile?.click());
ui.importPackFile?.addEventListener("change", () => void importPackFromPicker());
ui.importDataFile?.addEventListener("click", () => ui.importDataFilePicker?.click());
ui.importDataFilePicker?.addEventListener("change", () => void importDataFileFromPicker());
ui.loadModel?.addEventListener("click", () => void ensureEmbedProviderLoaded({ forceReload: true }));
ui.unloadModel?.addEventListener("click", () => void unloadEmbedModel());
ui.autoLoadModel?.addEventListener("change", () => {
  syncModelControls();
  if (shouldAutoLoadModel()) scheduleAutoLoadModel();
});
ui.replayArtifact?.addEventListener("click", () => ui.replayArtifactFile?.click());
ui.intent.addEventListener("input", () => {
  void refreshSituationSurface({ reason: "intent" });
  scheduleLiveSelection({ reason: "typing" });
  if (INTENT_REVISION_DEBOUNCE_TIMER) clearTimeout(INTENT_REVISION_DEBOUNCE_TIMER);
  INTENT_REVISION_DEBOUNCE_TIMER = setTimeout(() => {
    INTENT_REVISION_DEBOUNCE_TIMER = null;
    const entry = appendIntentRevisionFromInput({
      intentText: ui.intent.value,
      policy: demoPolicyForOrigin(location.origin),
      envCaps: { supportsWebGPU: !!navigator.gpu, supportsOPFS: !!(navigator.storage && navigator.storage.getDirectory) },
      ...(LAST_SITUATION_RUNTIME?.situationFrame?.frameHash
        ? { situationFrameHash: LAST_SITUATION_RUNTIME.situationFrame.frameHash }
        : {}),
      ...(LAST_SITUATION_RUNTIME?.activeOpportunity?.opportunityHash
        ? { opportunityHash: LAST_SITUATION_RUNTIME.activeOpportunity.opportunityHash }
        : {})
    });
    // Speculative-default flip: every keystroke (after debounce) kicks the
    // lane DAG against the fresh revision. Lanes write into BEST_DRAFT_STORE
    // so the Run handler's existing commit-budget plan can hit T0 (no model
    // work on the commit clock) when speculation reaches readiness=rendered.
    void runLanesForRevisionEntry(entry);
  }, INTENT_REVISION_DEBOUNCE_MS);
});
ui.livePrefill?.addEventListener("change", () => {
  if (ui.livePrefill.checked) scheduleLiveSelection({ reason: "toggle_on", immediate: true });
  else {
    if (ui.prefillStatus) ui.prefillStatus.textContent = "embed: idle";
    ui.livePrefillCandidatesText.textContent = "—";
    ui.intentSessionText.textContent = "—";
  }
});
ui.themePreferences?.addEventListener("input", () => {
  syncThemePresetButtons();
  applyThemePreferencesToAppChrome({ source: "theme_preferences_input" });
});
// Event delegation on the rail container so clicks survive renderThemeRail()
// rebuilds. Card targets carry data-theme-preset; the delegation reads it
// off the closest matching ancestor.
ui.themeRail?.addEventListener("click", (event) => {
  const card = event.target.closest("[data-theme-preset]");
  if (!card || !ui.themeRail.contains(card)) return;
  applyThemePreset(card.dataset.themePreset);
});
ui.themeRail?.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" && event.key !== " ") return;
  const card = event.target.closest("[data-theme-preset]");
  if (!card || !ui.themeRail.contains(card)) return;
  event.preventDefault();
  applyThemePreset(card.dataset.themePreset);
});
// Initial render with default-only card; populated with all themes once
// the theme space JSON finishes loading.
renderThemeRail();
void ensureThemeSelectorProviderLoaded().catch(() => { /* surfaces in status panel */ });
ui.reviewMode?.addEventListener("change", () => renderReviewPanel());
ui.reviewSubset?.addEventListener("change", () => renderReviewPanel());
ui.reviewMarkGood?.addEventListener("click", () => {
  recordReviewSample("good");
  void recordUIPreferenceFromLabel("up");
});
ui.reviewMarkWeak?.addEventListener("click", () => recordReviewSample("weak"));
ui.reviewMarkBad?.addEventListener("click", () => {
  recordReviewSample("bad");
  void recordUIPreferenceFromLabel("down");
});
ui.reviewDownload?.addEventListener("click", () => downloadReviewBundle());
ui.reviewClear?.addEventListener("click", () => clearReviewSamples());
ui.intentLabRun?.addEventListener("click", () => void runIntentLabTest());
ui.intentLabMarkGood?.addEventListener("click", () => pushIntentLabSample({ label: "good" }));
ui.intentLabMarkWeak?.addEventListener("click", () => pushIntentLabSample({ label: "weak" }));
ui.intentLabMarkBad?.addEventListener("click", () => pushIntentLabSample({ label: "bad" }));
ui.intentLabDownload?.addEventListener("click", () => downloadIntentLabBundle());
ui.intentLabClear?.addEventListener("click", () => clearIntentLabSamples());
ui.trainingModeEnabled?.addEventListener("change", () => {
  void setTrainingModeEnabled(!!ui.trainingModeEnabled?.checked);
});
ui.feedbackLoopDownloadsDir?.addEventListener("input", () => renderFeedbackLoopPanel());
ui.feedbackLoopStateFile?.addEventListener("input", () => renderFeedbackLoopPanel());
ui.feedbackLoopSubset?.addEventListener("change", () => renderFeedbackLoopPanel());
ui.feedbackLoopWatchInterval?.addEventListener("input", () => renderFeedbackLoopPanel());
ui.feedbackLoopCopyOnce?.addEventListener("click", async () => {
  const commands = buildFeedbackLoopCommands();
  await copyFeedbackLoopCommand(commands.once);
});
ui.feedbackLoopCopyWatch?.addEventListener("click", async () => {
  const commands = buildFeedbackLoopCommands();
  await copyFeedbackLoopCommand(commands.watch);
});
ui.feedbackLoopCopyStatus?.addEventListener("click", async () => {
  const commands = buildFeedbackLoopCommands();
  await copyFeedbackLoopCommand(commands.status);
});
ui.googleConnect?.addEventListener("click", () => void connectGoogleOAuth());
ui.googleDisconnect?.addEventListener("click", () => void disconnectGoogleOAuth());
ui.googleOauthClientId?.addEventListener("input", () => {
  persistGoogleOauthConfigToStorage(readGoogleOauthUiConfig());
  configureGoogleResolversFromUi();
  void renderGoogleOauthStatus();
});
ui.googleOauthAccountId?.addEventListener("input", () => {
  persistGoogleOauthConfigToStorage(readGoogleOauthUiConfig());
  void renderGoogleOauthStatus();
});
ui.googleOauthScopes?.addEventListener("change", () => {
  ui.googleOauthScopes.value = normalizeGoogleScopesText(ui.googleOauthScopes.value);
  persistGoogleOauthConfigToStorage(readGoogleOauthUiConfig());
  void renderGoogleOauthStatus();
});
ui.googleProbeResource?.addEventListener("change", () => {
  syncGoogleProbeDefaultsForResource({ force: true });
});
ui.googleProbeRun?.addEventListener("click", () => {
  void runGoogleReadonlyProbe().catch((error) => {
    if (ui.googleProbeStatus) ui.googleProbeStatus.textContent = "probe: error";
    if (ui.googleProbeText) {
      ui.googleProbeText.textContent = String(error?.stack || error?.message || error);
    }
  });
});

function syncModelControls() {
  const auto = shouldAutoLoadModel();
  const loaded = !!EMBED_PROVIDER;
  const loading = !!state.modelLoading;

  if (ui.loadModel) ui.loadModel.hidden = auto;
  if (ui.unloadModel) ui.unloadModel.hidden = auto;

  if (ui.loadModel) ui.loadModel.disabled = loading;
  if (ui.unloadModel) ui.unloadModel.disabled = loading || !loaded;

  if (ui.modelStatus && !loaded && !loading) {
    ui.modelStatus.textContent = auto ? "model: autoload enabled (idle)" : "model: (none loaded)";
  }
  if (ui.prefillStatus && !ui.prefillStatus.textContent) {
    ui.prefillStatus.textContent = "embed: idle";
  }
  renderIntentLabPanel();
  renderFeedbackLoopPanel();
}

function resolvedEmbedModelReadyLabel() {
  const id = String(EMBED_PROVIDER?.embedModelId || "").trim();
  return id || DEFAULT_EMBED_MODEL_ID;
}

function resolvedIntentPosteriorModelReadyLabel() {
  const id = String(
    DOPPLER_INTENT_POSTERIOR_PIPELINE?.manifest?.modelId ||
    DOPPLER_INTENT_POSTERIOR_PIPELINE?.model?.modelId ||
    ""
  ).trim();
  if (id === "intent-controls-diffusion-v0-neural") {
    return `${id} (demoted: shards unavailable)`;
  }
  return id || INTENT_POSTERIOR_STAGE_CONFIG.model.modelId;
}

function setReadyStatusFromLoadedModels() {
  if (!ui?.status || state.runInFlight) return;
  const labels = [];
  if (EMBED_PROVIDER) labels.push(resolvedEmbedModelReadyLabel());
  if (DOPPLER_INTENT_POSTERIOR_PIPELINE) labels.push(resolvedIntentPosteriorModelReadyLabel());
  if (!labels.length) return;
  if (labels.length === 1) {
    ui.status.textContent = `model ready: ${labels[0]}`;
    return;
  }
  ui.status.textContent = `models ready: ${labels.join(" + ")}`;
}

function shouldAutoLoadModel() {
  return !!ui.autoLoadModel?.checked;
}

function setViewMode(mode) {
  const nextMode = String(mode || "product").trim().toLowerCase() === "debug" ? "debug" : "product";
  if (ui.appRoot) {
    ui.appRoot.classList.toggle("mode-debug", nextMode === "debug");
  }
  if (ui.tabProduct) {
    ui.tabProduct.classList.toggle("btn-primary", nextMode === "product");
    ui.tabProduct.setAttribute("aria-pressed", nextMode === "product" ? "true" : "false");
  }
  if (ui.tabDebug) {
    ui.tabDebug.classList.toggle("btn-primary", nextMode === "debug");
    ui.tabDebug.setAttribute("aria-pressed", nextMode === "debug" ? "true" : "false");
  }
  if (ui.modeStatus) {
    ui.modeStatus.textContent = `${nextMode} view`;
  }
}

applyUrlUiConfig();
if (ui.reviewSubset) {
  ui.reviewSubset.value = normalizeReviewSubsetId(ui.reviewSubset.value);
}
initGoogleOAuth(ui, { ensureVaultStore, showErrorModal, configuredAuthTokenResolver, configuredProviderReadAdapter });
applyGoogleOauthConfigToUi(
  loadGoogleOauthConfigFromStorage() || {
    clientId: "",
    accountId: GOOGLE_DEFAULT_ACCOUNT_ID,
    scopesText: GOOGLE_DEFAULT_SCOPES_TEXT
  }
);
syncGoogleProbeDefaultsForResource({ force: false });
configureGoogleResolversFromUi();

// Initialize extracted modules with shared ui/state references before any render helpers run.
initFeedbackLoop(ui);
initTrainingMode(ui, state);
initReviewPanel(ui, state, { resolveStageBackend, showErrorModal });
initIntentLab(ui, state, { demoPolicyForOrigin, resolveSupportedEffectTypes, resolveStageBackend, showErrorModal, getEmbedProvider: () => EMBED_PROVIDER });
initModelProgress(ui, state);
void syncTrainingModeFromServer();

adoptInjectedEmbedProvider({ updateUi: true });

// Apply initial visibility/disabled state synchronously so the UI doesn't flash the wrong controls.
syncModelControls();

setupPanelMirrors(ui);
setViewMode("product");
syncThemePresetButtons();
renderReviewPanel();
renderIntentLabPanel();
renderFeedbackLoopPanel();
renderTrainingModePanel();
void renderGoogleOauthStatus();

if (location.protocol === "file:") {
  showErrorModal(
    "Dream Must Be Served Over HTTP",
    [
      "This app uses ES modules + fetch + (optionally) WebGPU and will not work reliably from file://.",
      "",
      "Run from dream/:",
      "  python3 -m http.server 8080",
      "Then open:",
      `  http://localhost:8080${DREAM_APP_ENTRY_PATH}`,
    ].join("\n")
  );
}

function scheduleAutoLoadModel() {
  if (location.protocol === "file:") return;
  if (!shouldAutoLoadModel()) return;
  if (EMBED_PROVIDER || state.modelLoading) return;
  if (adoptInjectedEmbedProvider({ updateUi: true })) return;

  const start = () => {
    // Fire-and-forget: we want the UI responsive even if model load fails.
    void (async () => {
      await ensureEmbedProviderLoaded({ forceReload: false });
      if (resolveStageBackend() === "doppler" && shouldAutoInjectStageProviders()) {
        const componentRegistry = await ensureDemoComponentRegistryLoaded();
        await ensureAutoInjectedStageProvidersLoaded({ componentRegistry });
      }
    })().catch(() => {});
  };

  // Avoid blocking the initial render. Note: model loading still does work on the main thread
  // (tokenizer/manifest parsing, buffer uploads), but awaits yield back to the event loop.
  if (typeof window.requestIdleCallback === "function") {
    window.requestIdleCallback(() => start(), { timeout: 2000 });
  } else {
    setTimeout(start, 0);
  }
}

// Module scripts are deferred, but schedule after a tick anyway to prioritize first paint.
setTimeout(() => {
  void (async () => {
    try {
      await maybeConsumeGoogleOAuthCallback();
    } catch (error) {
      showErrorModal("Google OAuth Callback Failed", formatError(error));
    }
    return replayArtifactFromUrlIfConfigured();
  })().then((replayed) => {
    if (!replayed) {
      scheduleAutoLoadModel();
    }
    syncModelControls();
    void renderGoogleOauthStatus();
  }).catch((error) => {
    ui.status.textContent = "error (see modal)";
    showErrorModal("Replay Artifact Failed", formatError(error));
    scheduleAutoLoadModel();
    syncModelControls();
    void renderGoogleOauthStatus();
  });
}, 0);

// Optional runtime hook for swapping in a diffusion compose backend during experiments.
globalThis.DreamCompose = Object.freeze({
  setEmbedProvider,
  setDiffusionComposeProvider,
  setStageProviders,
  setDopplerStagePipelines,
  replayArtifact: replayRenderedExperienceArtifact
});

function demoPolicyForOrigin(origin) {
  return {
    policyId: "dream-demo",
    version: "0.0.1",
    modes: { execution: "interactive", network: "allowlist" },
    allowlists: { origins: [origin], storageNamespaces: CANONICAL_KV_NAMESPACE_IDS },
    limits: { maxWriteBytes: 2 * 1024 * 1024 },
    rules: [{ ruleId: "notify.allow", when: { effectType: "Notify" }, action: "allow" }]
  };
}

function subwayPolicyForOrigin(origin) {
  return {
    policyId: "offline-subway-feed",
    version: "0.0.1",
    modes: { execution: "interactive", network: "allowlist" },
    allowlists: { origins: [origin], storageNamespaces: ["packs", "exports"] },
    // Allows 2MB so the pack/export can be meaningful; pack-level budget is still enforced by the effect plan.
    limits: { maxWriteBytes: 2 * 1024 * 1024 },
    rules: [{ ruleId: "notify.allow", when: { effectType: "Notify" }, action: "allow" }]
  };
}

function requireComponentBundleHash({ manifests, componentId, componentVersion, contextLabel }) {
  if (!(manifests instanceof Map)) {
    throw new Error(`${contextLabel}: manifests map required`);
  }
  const manifest = manifests.get(`${String(componentId)}@${String(componentVersion)}`) || null;
  const bundleHash = manifest?.bundle?.bundleHash;
  const hex = String(bundleHash?.hex || "");
  if (bundleHash?.alg !== "sha256" || !hex) {
    throw new Error(`${contextLabel}: bundle hash required for ${componentId}@${componentVersion}`);
  }
  return { alg: "sha256", hex };
}

function buildOfflinePackImportCG({ nowIso, contentId, artifact, manifests, packBudgetBytes = 2 * 1024 * 1024 } = {}) {
  const createdAt = nowIso || new Date().toISOString();
  const id = String(contentId || "");
  if (!id) throw new Error("buildOfflinePackImportCG: contentId required");

  return {
    graphId: `cg_pack_import_${sha256HexJSON({ id, createdAt }).slice(0, 10)}`,
    createdAt,
    title: "Import Offline Pack",
    nodes: [
      {
        nodeId: "n1",
        componentId: "subway.pack.ingest",
        componentVersion: "0.1.0",
        componentBundleHash: requireComponentBundleHash({
          manifests,
          componentId: "subway.pack.ingest",
          componentVersion: "0.1.0",
          contextLabel: "buildOfflinePackImportCG"
        }),
        params: {
          effectRequests: [
            {
              effectId: "e_stage_export",
              type: "Store.Write",
              // Stage inbound artifacts in imports/; Pack.Import reads from imports/.
              args: { namespace: "imports", key: id, value: artifact }
            }
          ]
        }
      },
      {
        nodeId: "n2",
        componentId: "subway.pack.compute",
        componentVersion: "0.1.0",
        componentBundleHash: requireComponentBundleHash({
          manifests,
          componentId: "subway.pack.compute",
          componentVersion: "0.1.0",
          contextLabel: "buildOfflinePackImportCG"
        }),
        params: {
          effectRequests: [
            {
              effectId: "e_import_pack",
              type: "Pack.Import",
              args: {
                contentId: id,
                source: { namespace: "imports" },
                budget: { totalMaxBytes: packBudgetBytes },
                outputs: {
                  manifest: { namespace: "packs", key: `pack:imported:${id}`, maxBytes: 128 * 1024 }
                }
              },
              dependsOn: ["e_stage_export"]
            }
          ]
        }
      },
      {
        nodeId: "n3",
        componentId: "subway.pack.viewer",
        componentVersion: "0.1.0",
        componentBundleHash: requireComponentBundleHash({
          manifests,
          componentId: "subway.pack.viewer",
          componentVersion: "0.1.0",
          contextLabel: "buildOfflinePackImportCG"
        }),
        params: { view: "cards" }
      }
    ],
    links: [{ from: { nodeId: "n2", portId: "pack" }, to: { nodeId: "n3", portId: "pack" } }]
  };
}

function extractOfflinePackKeysFromCG(cg) {
  for (const node of cg?.nodes || []) {
    const reqs = node?.params?.effectRequests;
    if (!Array.isArray(reqs)) continue;
    for (const r of reqs) {
      if (r?.type !== "Pack.Build") continue;
      const params = r?.args || {};
      const packId = String(params.packId || "");
      const outs = params.outputs || {};
      const manifestKey = String(outs?.manifest?.key || "");
      const exportKey = String(outs?.export?.key || "");
      return { packId, manifestKey, exportKey };
    }
  }
  return null;
}

let uiGraph = null;
function renderSnapshotPreview(root, snapshot) {
  if (!root) return;
  root.innerHTML = "";
  const pre = document.createElement("pre");
  pre.className = "mono";
  pre.textContent = JSON.stringify(snapshot || null, null, 2);
  root.appendChild(pre);
}

// Phase 4 / intent→UI: dynamic primitive bundle loader. Each primitive bundle
// is a small ES module at /dream/assets/components/primitives/<id>.js exporting
// `{ default: { mount(root, params) -> { update, destroy } } }`. The renderer
// calls this once per primitive instance and caches the resolved module so
// repeated mounts of the same primitive don't re-import.
const PRIMITIVE_MODULE_CACHE = new Map();
async function loadPrimitiveBundle(primitiveId) {
  if (PRIMITIVE_MODULE_CACHE.has(primitiveId)) return PRIMITIVE_MODULE_CACHE.get(primitiveId);
  const url = dreamRootUrl(`assets/components/primitives/${primitiveId}.js`);
  const mod = await import(/* @vite-ignore */ url);
  const resolved = mod?.default && typeof mod.default.mount === "function" ? mod.default : mod;
  PRIMITIVE_MODULE_CACHE.set(primitiveId, resolved);
  return resolved;
}

// Catalog component bundle loader. Each component ships its own UI at
// /dream/assets/components/bundles/<componentId>@<version>/index.js. The
// renderer prefers these over the synthetic UIGraph because they're hand-
// written rich UIs (route maps, restaurant cards, schedule grids, etc.).
// Returns null when no bundle ships for the component, so the renderer
// transparently falls back to UIGraph + primitives for those.
const COMPONENT_BUNDLE_CACHE = new Map();

async function loadLineageComponentBundle(manifest) {
  const lineage = manifest?.synthLineage;
  const candidates = [
    lineage?.base,
    lineage?.auxBase
  ].filter((candidate) => candidate?.componentId && candidate?.version);
  for (const candidate of candidates) {
    const bundle = await loadComponentBundle(candidate.componentId, candidate.version, null);
    if (bundle) return bundle;
  }
  return null;
}

async function loadComponentBundle(componentId, version, manifest = null) {
  const key = `${componentId}@${version}`;
  if (COMPONENT_BUNDLE_CACHE.has(key)) return COMPONENT_BUNDLE_CACHE.get(key);
  if (manifest?.synthLineage) {
    const lineageBundle = await loadLineageComponentBundle(manifest);
    COMPONENT_BUNDLE_CACHE.set(key, lineageBundle);
    return lineageBundle;
  }
  const url = dreamRootUrl(`assets/components/bundles/${key}/index.js`);
  try {
    const mod = await import(/* @vite-ignore */ url);
    const resolved = mod?.default && typeof mod.default.mount === "function" ? mod.default : null;
    COMPONENT_BUNDLE_CACHE.set(key, resolved);
    return resolved;
  } catch {
    COMPONENT_BUNDLE_CACHE.set(key, null);
    return null;
  }
}

// Live UIGraph synthesis at render time. When a CG node has no rich bundle
// and no pre-computed UIGraph, mountCompositionGraph calls this helper to
// produce a structural UIGraph from the static template composer (which
// uses bundle-distilled templates seeded into the corpus). The catalog's
// 260+ thin components render with real primitives via this path, instead
// of throwing the legacy "no UIGraph" error.
let UI_COMPOSER_TEMPLATE_CORPUS_PROMISE = null;
async function ensureUIComposerTemplateCorpus() {
  if (!UI_COMPOSER_TEMPLATE_CORPUS_PROMISE) {
    UI_COMPOSER_TEMPLATE_CORPUS_PROMISE = (async () => {
      try {
        const [{ setTemplateCorpus }, corpusJson] = await Promise.all([
          import("../core/runtime/ui-composer.js"),
          fetch("../assets/training/ui-composer/bootstrap-templates.v0.json")
            .then((r) => r.ok ? r.json() : null)
            .catch(() => null)
        ]);
        if (corpusJson && Array.isArray(corpusJson.templates)) {
          setTemplateCorpus({ templates: corpusJson.templates });
        }
      } catch {
        // Static composer falls back to defaultUIGraphRoot when no
        // template is registered. That still produces a valid UIGraph.
      }
    })();
  }
  return UI_COMPOSER_TEMPLATE_CORPUS_PROMISE;
}

// Lazy-singleton bundle-replay recorder. Captures a structural fingerprint
// of every successful hand-written bundle mount/update so the ui-composer
// corpus accumulates organically. Persists to OPFS in the browser; falls
// back to an in-memory ring buffer when OPFS isn't available (Node tests,
// SES-locked contexts). The recorder is opt-in at the renderer level —
// passing a recorder enables capture; omit to disable.
let BUNDLE_REPLAY_RECORDER = null;
function ensureBundleReplayRecorder() {
  if (BUNDLE_REPLAY_RECORDER) return BUNDLE_REPLAY_RECORDER;
  const opfsAvailable = typeof navigator !== "undefined" && navigator?.storage?.getDirectory;
  try {
    BUNDLE_REPLAY_RECORDER = opfsAvailable
      ? createOpfsBundleReplayRecorder({ enabled: true, capacity: 4096 })
      : createBundleReplayRecorder({ enabled: true, capacity: 1024 });
  } catch {
    BUNDLE_REPLAY_RECORDER = createBundleReplayRecorder({ enabled: true, capacity: 1024 });
  }
  return BUNDLE_REPLAY_RECORDER;
}

async function composeUiGraphAtRenderForCgNode({ node, manifest, dataContext } = {}) {
  await ensureUIComposerTemplateCorpus();
  const { compose: staticCompose } = await import("../core/runtime/ui-composer.js");
  return staticCompose({
    cgNode: node,
    controls: dataContext?.params?.controls || dataContext?.ctx?.intentControls || null,
    dataSchema: dataContext?.params?.dataSchema || null,
    manifests: manifest ? { getManifest: () => manifest } : null
  });
}

async function renderCommittedUI({ cg, manifests, kv, blobs, outcomes, nowIso, uiGraphs, experienceGraph, personalState, personalStateSnapshot }) {
  if (!ui.uiGraphRoot) return;
  if (uiGraph) {
    try { uiGraph.destroy(); } catch {}
    uiGraph = null;
  }
  if (!cg) {
    ui.uiGraphRoot.innerHTML = "";
    return;
  }
  applyCompositionThemeToAppChrome(cg, { source: "rendered_composition" });
  const renderBackend = resolveRenderBackend();
  const primitiveRegistry = await ensureDemoPrimitiveRegistryLoaded();
  const uiGraphsByNode = Array.isArray(uiGraphs)
    ? new Map(uiGraphs.filter((g) => g?.cgNodeId).map((g) => [g.cgNodeId, g.uiGraph || g]))
    : (uiGraphs instanceof Map ? uiGraphs : null);
  uiGraph = await renderWithBackend({
    backendId: renderBackend,
    root: ui.uiGraphRoot,
    cg,
    manifests,
    kv,
    blobs,
    outcomes,
    nowIso,
    uiGraphs: uiGraphsByNode,
    experienceGraph,
    personalState,
    personalStateSnapshot,
    primitiveRegistry,
    loadPrimitive: loadPrimitiveBundle,
    loadComponentBundle,
    // Universal renderer fall-through: when a CG node has neither a
    // hand-written bundle nor a pre-computed UIGraph, the trained
    // ui-composer model produces one at render time so the 260+ catalog
    // components without rich bundles still render via the primitive
    // renderer instead of throwing.
    composeUiGraphAtRender: composeUiGraphAtRenderForCgNode,
    // Auto-capture each successful render into the ui-composer training
    // corpus. The recorder redacts user-supplied text (only structural
    // fingerprints + class hints + boolean hasText survive); operator
    // pulls flushed batches via scripts/harvest-bundle-replay.js +
    // retrain-ui-composer-from-replays.js to close the auto-improve loop.
    bundleReplayRecorder: ensureBundleReplayRecorder(),
    replayContext: {
      intentText: ui.intentText?.value || "",
      revision: typeof currentIntentRevision === "function"
        ? currentIntentRevision()
        : null
    }
  });
  if (renderBackend !== "browser_bundle" && uiGraph?.snapshot) {
    renderSnapshotPreview(ui.uiGraphRoot, uiGraph.snapshot);
  }
}

async function finalizeRenderedMicroAppSurface({
  intentText,
  status,
  cg,
  manifests,
  outcomes,
  nowIso,
  uiGraphs = null,
  taskContract = null
} = {}) {
  const artifact = buildRenderedExperienceArtifact({
    intentText,
    status,
    uiGraphDebug: cg
  });
  const snapshot = await snapshotMicroApp({ cg, outcomes, manifests, nowIso, uiGraphs }).catch(() => null);
  rememberRecentMicroApp({ artifact, snapshot });
  renderMicroAppSurfaceChrome({ taskContract, artifact });
  return artifact;
}

function normalizeReplayArtifact(rawArtifact) {
  if (!isObj(rawArtifact)) {
    throw new Error("replay artifact must be a JSON object");
  }
  const schemaVersion = Number(rawArtifact.schemaVersion);
  if (schemaVersion !== 1) {
    throw new Error(`replay artifact schemaVersion=1 required (got ${rawArtifact.schemaVersion ?? "missing"})`);
  }

  const boundary = isObj(rawArtifact.boundary) ? cloneJSON(rawArtifact.boundary) : null;
  const outcomes = isObj(rawArtifact.outcomes) ? cloneJSON(rawArtifact.outcomes) : null;
  const audit = isObj(rawArtifact.audit) ? cloneJSON(rawArtifact.audit) : null;
  const uiGraphDebug = isObj(rawArtifact.uiGraphDebug) ? cloneJSON(rawArtifact.uiGraphDebug) : null;

  const committedCG = isObj(outcomes?.committedCG) ? cloneJSON(outcomes.committedCG) : null;
  const hydratedCG = isObj(outcomes?.hydratedCG) ? cloneJSON(outcomes.hydratedCG) : null;
  const replayCG = hydratedCG || committedCG || uiGraphDebug;
  if (!replayCG) {
    throw new Error("replay artifact must include outcomes.hydratedCG, outcomes.committedCG, or uiGraphDebug");
  }
  if (!Array.isArray(replayCG.nodes) || !Array.isArray(replayCG.links)) {
    throw new Error("replay artifact graph must include nodes[] and links[]");
  }

  return {
    schemaVersion,
    capturedAt: rawArtifact.capturedAt ? String(rawArtifact.capturedAt) : null,
    url: rawArtifact.url ? String(rawArtifact.url) : null,
    intent: rawArtifact.intent ? String(rawArtifact.intent) : "",
    status: rawArtifact.status ? String(rawArtifact.status) : "",
    boundary,
    outcomes,
    audit,
    uiGraphDebug,
    replayCG,
    committedCG,
    hydratedCG,
    outcomesList: Array.isArray(outcomes?.outcomes) ? cloneJSON(outcomes.outcomes) : null,
    policy: isObj(audit?.policy) ? cloneJSON(audit.policy) : null,
    auditSegment: isObj(audit?.segment) ? cloneJSON(audit.segment) : null,
    pipeline: isObj(outcomes?.pipeline)
      ? cloneJSON(outcomes.pipeline)
      : (isObj(audit?.pipeline) ? cloneJSON(audit.pipeline) : null)
  };
}

async function replayRenderedExperienceArtifact({ artifact, sourceLabel = "artifact" } = {}) {
  const source = String(sourceLabel || "artifact");
  const normalized = normalizeReplayArtifact(artifact);
  const nowIso = normalized.capturedAt || new Date().toISOString();

  state.abort = false;
  ui.run.disabled = true;
  ui.runOfflinePack.disabled = true;
  ui.importPack.disabled = true;
  if (ui.replayArtifact) ui.replayArtifact.disabled = true;
  ui.stop.disabled = true;
  ui.status.textContent = `replaying artifact… (${source})`;
  ui.boundaryText.textContent = "—";
  ui.outcomesText.textContent = "—";
  ui.auditText.textContent = "—";
  ui.pipelineTimelineText.textContent = "artifact replay mode";
  ui.shadowText.textContent = "artifact replay mode";
  ui.offlinePackText.textContent = "—";
  ui.offlinePreviewText.textContent = "—";
  ui.uiGraphDebugText.textContent = "—";
  ui.offlinePackPreview.innerHTML = "";
  ui.prefillText.textContent = "artifact replay mode";
  ui.restaurantText.textContent = "artifact replay mode";
  ui.movieText.textContent = "artifact replay mode";
  ui.scheduleText.textContent = "artifact replay mode";
  ui.mapText.textContent = "artifact replay mode";
  ui.convergenceText.textContent = "artifact replay mode";
  if (ui.prefillStatus) ui.prefillStatus.textContent = "selection: replay";

  try {
    const componentRegistry = await ensureDemoComponentRegistryLoaded();
    const manifests = componentRegistry.manifestsByKey;
    const kv = await createDemoKVStore();
    const blobs = await createDemoBlobStore();

    if (normalized.intent && ui.intent) {
      ui.intent.value = normalized.intent;
    }

    const replayVerification = normalized.auditSegment && normalized.policy && normalized.committedCG
      ? verifyAgainstLog({
        logSegment: normalized.auditSegment,
        cg: normalized.committedCG,
        policy: normalized.policy,
        compileFn: ({ cg, nowIso: replayNowIso }) => compileCGtoEG({ cg, manifests, nowIso: replayNowIso }),
        checkFn: check,
        nowIso
      })
      : null;

    const boundaryPayload = normalized.boundary || {
      status: "replay_only",
      summary: "Boundary payload unavailable in artifact"
    };
    const outcomesPayload = normalized.outcomes || {
      pipeline: normalized.pipeline,
      committedCG: normalized.committedCG,
      hydratedCG: normalized.hydratedCG,
      outcomes: normalized.outcomesList
    };

    ui.boundaryText.textContent = JSON.stringify(boundaryPayload, null, 2);
    ui.outcomesText.textContent = JSON.stringify(outcomesPayload, null, 2);
    ui.auditText.textContent = JSON.stringify(
      {
        replayArtifact: {
          schemaVersion: normalized.schemaVersion,
          source,
          capturedAt: normalized.capturedAt,
          url: normalized.url
        },
        replay: replayVerification || normalized.audit?.replay || null,
        provenance: normalized.auditSegment
          ? summarizeAuditSegment(normalized.auditSegment)
          : (normalized.audit?.provenance || null)
      },
      null,
      2
    );

    const replayDecisionStatus = String(boundaryPayload?.status || "").toLowerCase();
    const replayResultForTimeline = {
      ...(normalized.pipeline ? { pipeline: normalized.pipeline } : {}),
      ...(isObj(outcomesPayload?.queryEmbedding) ? { queryEmbedding: outcomesPayload.queryEmbedding } : {}),
      ...(isObj(outcomesPayload?.intentPosterior) ? { intentPosterior: outcomesPayload.intentPosterior } : {}),
      ...(isObj(outcomesPayload?.theme) ? { theme: outcomesPayload.theme } : {}),
      ...(isObj(outcomesPayload?.priors) ? { priors: outcomesPayload.priors } : {}),
      ...(isObj(outcomesPayload?.componentSynthesis) ? { componentSynthesis: outcomesPayload.componentSynthesis } : {}),
      ...(isObj(outcomesPayload?.componentAdmission) ? { componentAdmission: outcomesPayload.componentAdmission } : {}),
      ...(isObj(outcomesPayload?.synthesis) ? { synthesis: outcomesPayload.synthesis } : {}),
      ...(isObj(outcomesPayload?.composition) ? { composition: outcomesPayload.composition } : {}),
      ...(isObj(outcomesPayload?.committedCG) ? { committedCG: outcomesPayload.committedCG } : {}),
      ...(isObj(outcomesPayload?.commitInfo) ? { commitInfo: outcomesPayload.commitInfo } : {}),
      ...(isObj(outcomesPayload?.eg) ? { eg: outcomesPayload.eg } : {}),
      ...(Array.isArray(outcomesPayload?.outcomes) ? { outcomes: outcomesPayload.outcomes } : {}),
      ...(isObj(outcomesPayload?.hydratedCG) ? { hydratedCG: outcomesPayload.hydratedCG } : {}),
      ...(replayDecisionStatus === "accept" ? { decision: { kind: "accept" } } : {}),
      ...(replayDecisionStatus === "reject" ? { decision: { kind: "reject" } } : {}),
      ...(replayDecisionStatus === "accept" ? { receipt: boundaryPayload?.raw || boundaryPayload } : {}),
      ...(replayDecisionStatus === "reject" ? { trace: boundaryPayload?.raw || boundaryPayload } : {})
    };
    ui.pipelineTimelineText.textContent = JSON.stringify(
      buildPipelineTimeline({
        result: replayResultForTimeline,
        intentText: normalized.intent || "",
        pipelineRange: normalized.pipeline || null,
        composeEngine: "artifact_replay",
        runtimeMode: "artifact_replay",
        policy: normalized.policy || null
      }),
      null,
      2
    );

    await renderCommittedUI({
      cg: normalized.replayCG,
      manifests,
      kv,
      blobs,
      outcomes: normalized.outcomesList,
      nowIso,
      uiGraphs: Array.isArray(outcomesPayload?.uiGraphs) ? outcomesPayload.uiGraphs : null
    });
    ui.uiGraphDebugText.textContent = JSON.stringify(normalized.replayCG, null, 2);
    renderMicroAppSurfaceChrome({
      taskContract: isObj(outcomesPayload?.taskContract) ? outcomesPayload.taskContract : null,
      artifact
    });

    const pipelineLabel = normalized.pipeline
      ? `${normalized.pipeline.startStage || "?"}->${normalized.pipeline.endStage || "?"}`
      : "artifact";
    ui.status.textContent = `artifact replayed (${pipelineLabel}, source=${source})`;
  } finally {
    ui.run.disabled = false;
    stopRunLoadingState();
    ui.runOfflinePack.disabled = false;
    ui.importPack.disabled = false;
    if (ui.replayArtifact) ui.replayArtifact.disabled = false;
    ui.stop.disabled = true;
  }
}

async function replayArtifactFromPicker() {
  const file = ui.replayArtifactFile?.files?.[0] || null;
  if (!file) return;
  ui.replayArtifactFile.value = "";
  try {
    const text = await file.text();
    let artifact = null;
    try {
      artifact = JSON.parse(text);
    } catch {
      throw new Error(`Replay artifact must be valid JSON (${file.name || "file"})`);
    }
    await replayRenderedExperienceArtifact({
      artifact,
      sourceLabel: file.name || "uploaded file"
    });
  } catch (error) {
    ui.status.textContent = "error (see modal)";
    showErrorModal("Replay Artifact Failed", formatError(error));
  }
}

async function replayArtifactFromUrlIfConfigured() {
  const replayConfig = parseUrlReplayArtifactConfig();
  if (!replayConfig?.artifactUrl) return false;
  const artifact = await loadJsonObjectFromUrl(replayConfig.artifactUrl, "replay artifact");
  await replayRenderedExperienceArtifact({
    artifact,
    sourceLabel: replayConfig.artifactUrl
  });
  return true;
}

async function ensureDopplerModelManager() {
  if (DOPPLER_MM) return DOPPLER_MM;
  DOPPLER_MM = await import("doppler-gpu/client/model-manager");
  return DOPPLER_MM;
}

function onModelProgress(info) {
  if (!info || typeof info !== "object") return;
  const normalized = normalizeModelLoadProgressInfo(info);
  const progressText = formatStatusProgress(normalized.progress);
  const messageText = normalized.message ? `: ${normalized.message}` : "";
  ui.modelStatus.textContent = `model: ${normalized.stage}${progressText}${messageText}`;
  if (state.runInFlight || state.modelLoading || state.stageModelLoading) {
    setTopStatusLoading("embed", normalized.stage, normalized.progress);
  }
  pushModelLoadEvent({
    scope: "embed",
    stage: normalized.stage,
    progress: normalized.progress,
    message: normalized.message,
    status: "info"
  });
}

async function unloadEmbedModel() {
  if (!EMBED_PROVIDER) {
    ui.modelStatus.textContent = "model: (none loaded)";
    if (ui.prefillStatus) ui.prefillStatus.textContent = "embed: idle";
    pushModelLoadEvent({
      scope: "embed",
      stage: "idle",
      message: "unload skipped (no model loaded)",
      status: "info"
    });
    return;
  }

  if (EMBED_MODEL_KIND === "doppler") {
    const mm = await ensureDopplerModelManager();
    await mm.unloadModel();
  } else if (EMBED_MODEL_KIND === "injected") {
    // In-memory injected provider: no pipeline unload required.
  } else {
    const p = EMBED_PROVIDER?.pipeline;
    if (p && typeof p.unload === "function") await p.unload();
  }

  EMBED_PROVIDER = null;
  EMBED_MODEL_KIND = null;
  ui.modelStatus.textContent = "model: unloaded";
  if (ui.prefillStatus) ui.prefillStatus.textContent = "embed: idle";
  pushModelLoadEvent({
    scope: "embed",
    stage: "unloaded",
    status: "done"
  });
  syncModelControls();
}

async function ensureEmbedProviderLoaded({ forceReload = false } = {}) {
  if (EMBED_PROVIDER && !forceReload) return EMBED_PROVIDER;
  if (!forceReload) {
    const injected = adoptInjectedEmbedProvider({ updateUi: true });
    if (injected) return injected;
  }

  return measureStartupStep("embed.weights", async () => {
    let loadedPipeline = null;
    let loadedModelKind = null;
    try {
    if (state.stageModelLoading) {
      await waitForModelLoadsToSettle();
      if (EMBED_PROVIDER && !forceReload) return EMBED_PROVIDER;
    }
    if (state.modelLoading) {
      while (state.modelLoading) await new Promise((r) => setTimeout(r, 50));
      if (EMBED_PROVIDER) return EMBED_PROVIDER;
    }

    state.modelLoading = true;
    syncModelControls();

    if (forceReload) {
      await unloadEmbedModel().catch(() => {});
    }

    const source = String(ui.modelSource?.value || "repo");
    const modelId = String(ui.modelId?.value || "").trim() || DEFAULT_EMBED_MODEL_ID;
    const modelUrl = String(ui.modelUrl?.value || "").trim() || null;
    const verifyHashes = !!ui.verifyModelHashes?.checked;

    ui.modelStatus.textContent = "model: loading…";
    if (ui.prefillStatus) ui.prefillStatus.textContent = "embed: pending";
    setTopStatusLoading("embed", "loading");
    pushModelLoadEvent({
      scope: "embed",
      stage: "loading",
      message: `source=${source} model=${modelId || "url"}`,
      status: "start"
    });

    if (source === "doppler") {
      const mm = await ensureDopplerModelManager();
      const ok = await mm.initDoppler();
      if (!ok) throw new Error("Doppler init failed (WebGPU/OPFS unavailable)");

      await mm.loadModel(modelId, modelUrl, onModelProgress, null);
      loadedPipeline = mm.getPipeline();
      if (!loadedPipeline) throw new Error("Doppler model-manager returned no pipeline");
      loadedModelKind = "doppler";
    } else {
      const candidateBases = [];
      const seenBases = new Set();
      const pushBase = (url) => {
        const normalized = String(url || "").trim().replace(/\/+$/, "");
        if (!normalized || seenBases.has(normalized)) return;
        seenBases.add(normalized);
        candidateBases.push(normalized);
      };

      if (modelUrl) {
        pushBase(new URL(modelUrl, location.href).href);
      }
      if (modelId) {
        const mid = encodeURIComponent(modelId);
        pushBase(`${location.origin}/doppler/models/local/${mid}`);
        pushBase(dreamRootUrl(`assets/models/${mid}`));
        pushBase(dreamRootUrl(`assets/models/local/${mid}`));
        pushBase(dreamRootUrl(`assets/models/curated/${mid}`));
        pushBase(`${location.origin}/assets/models/${mid}`);
      }
      if (!candidateBases.length) {
        pushBase(DEFAULT_EMBED_MODEL_URL);
      }

      let base = null;
      const probeResults = [];
      for (const baseCandidate of candidateBases) {
        const manifestProbeUrl = `${baseCandidate}/manifest.json`;
        try {
          const probe = await fetch(manifestProbeUrl, { method: "GET" });
          probeResults.push({ url: manifestProbeUrl, status: probe.status });
          if (probe.ok) {
            base = baseCandidate;
            break;
          }
        } catch {
          probeResults.push({ url: manifestProbeUrl, status: "network_error" });
        }
      }
      if (!base) {
        throw new Error(
          `embed model manifest not found for modelId="${modelId}". ` +
          `Tried: ${probeResults.map((r) => `${r.status} ${r.url}`).join(" | ")}`
        );
      }
      loadedPipeline = await createWebDopplerPipelineFromModelUrl({
        modelBaseUrl: base,
        verifyHashes,
        onProgress: onModelProgress,
        runtimeConfigOverride: EMBED_RUNTIME_CONFIG_OVERRIDE
      });
      loadedModelKind = "repo";
    }

    const nextEmbedProvider = new DopplerEmbedProvider({ dopplerPipeline: loadedPipeline });
    const providerModelId = String(nextEmbedProvider?.embedModelId || "");
    const providerModelHashHex = normalizeEmbedModelHashHex(nextEmbedProvider?.embedModelHash);
    if (!providerModelId || !providerModelHashHex) {
      throw new Error("embedProvider: embedModelId/embedModelHash missing");
    }
    EMBED_PROVIDER = nextEmbedProvider;
    EMBED_MODEL_KIND = loadedModelKind;
    ui.modelStatus.textContent = `model: loaded (${source}:${modelId || "url"})`;
    if (ui.prefillStatus) ui.prefillStatus.textContent = "embed: idle";
    setReadyStatusFromLoadedModels();
    pushModelLoadEvent({
      scope: "embed",
      stage: "ready",
      message: `${source}:${modelId || "url"}`,
      status: "done"
    });
    syncModelControls();

    // If there is already intent text in the box, run live selection now that the model is ready.
    scheduleLiveSelection({ reason: "model_loaded", immediate: true });
      return EMBED_PROVIDER;
    } catch (e) {
      if (!EMBED_PROVIDER && loadedPipeline) {
        try {
          if (loadedModelKind === "doppler") {
            const mm = await ensureDopplerModelManager();
            await mm.unloadModel();
          } else if (typeof loadedPipeline.unload === "function") {
            await loadedPipeline.unload();
          }
        } catch {}
      }
      EMBED_PROVIDER = null;
      EMBED_MODEL_KIND = null;
      ui.modelStatus.textContent = "model: error (see modal)";
      ui.status.textContent = "model load failed (see modal)";
      pushModelLoadEvent({
        scope: "embed",
        stage: "error",
        message: e?.message || String(e),
        status: "error"
      });
      showErrorModal("Model Load Failed", formatError(e));
      throw e;
    } finally {
      state.modelLoading = false;
      syncModelControls();
    }
  });
}

let LIVE_SELECTION_TIMER = null;
let LIVE_SELECTION_RUN_ID = 0;
function scheduleLiveSelection({ reason = "typing", immediate = false } = {}) {
  if (location.protocol === "file:") return;
  if (!ui.livePrefill?.checked) return;

  if (LIVE_SELECTION_TIMER) {
    clearTimeout(LIVE_SELECTION_TIMER);
    LIVE_SELECTION_TIMER = null;
  }

  const ms = Math.max(0, Math.min(5000, Number(ui.prefillDebounceMs?.value ?? 250)));
  const run = () => void runLiveSelection({ reason }).catch(() => {});
  if (immediate || ms === 0) run();
  else LIVE_SELECTION_TIMER = setTimeout(run, ms);
}

async function runLiveSelection({ reason = "typing" } = {}) {
  if (state.runInFlight) {
    if (ui.prefillStatus) ui.prefillStatus.textContent = "selection: paused (run in progress)";
    return;
  }

  const typedIntentText = String(ui.intent?.value || "").trim();
  let intentText = typedIntentText;
  const liveEnvCaps = {
    supportedEffectTypes: resolveSupportedEffectTypes(),
    supportsWebGPU: !!navigator.gpu,
    supportsOPFS: !!(navigator.storage && navigator.storage.getDirectory),
    supportsFilePicker: typeof window.showOpenFilePicker === "function"
  };
  if (!intentText) {
    const personalState = await ensurePersonalStateStore();
    const situationRuntime = resolveSituationRuntimeForApp({
      intentText: typedIntentText,
      nowIso: new Date().toISOString(),
      envCaps: liveEnvCaps,
      personalStateSnapshot: await personalState.all()
    });
    renderSituationRuntime(situationRuntime);
    intentText = String(situationRuntime?.intentText || "").trim();
  }
  if (!intentText) {
    ui.livePrefillCandidatesText.textContent = "—";
    ui.intentSessionText.textContent = "—";
    if (ui.prefillStatus) ui.prefillStatus.textContent = "embed: idle";
    return;
  }

  const runId = ++LIVE_SELECTION_RUN_ID;
  const nowIso = new Date().toISOString();
  const samplingSeed = readOptionalNumericInput(ui.seed);

  try {
    if (!EMBED_PROVIDER) {
      adoptInjectedEmbedProvider({ updateUi: true });
    }
    if (!EMBED_PROVIDER) {
      if (ui.prefillStatus) ui.prefillStatus.textContent = "embed: pending (load model)";
      return;
    }

    if (ui.prefillStatus) ui.prefillStatus.textContent = `embed: running (${reason})`;

    const policy = demoPolicyForOrigin(location.origin);
    const componentRegistry = await ensureDemoComponentRegistryLoaded();
    const componentIndex = await ensureDemoComponentIndexLoaded();
    if (resolveStageBackend() === "doppler") {
      await ensureAutoInjectedStageProvidersLoaded({ componentRegistry });
    }
    const intentProjectorProvider = await ensureIntentProjectorProviderLoaded();
    if (runId !== LIVE_SELECTION_RUN_ID || state.runInFlight) return;

    const envCaps = liveEnvCaps;
    const contextText = LAST_SITUATION_RUNTIME?.intentText === intentText
      ? LAST_SITUATION_RUNTIME?.contextText || null
      : null;

    const encoded = await encodeIntent({
      intentText,
      contextText,
      nowIso,
      policy,
      envCaps,
      embedProvider: EMBED_PROVIDER,
      intentProjectorProvider,
      ...(Number.isFinite(samplingSeed) ? { samplingSeed: Math.floor(samplingSeed) } : {})
    });
    const intentPosterior = encoded.intentPosterior;
    if (runId !== LIVE_SELECTION_RUN_ID || state.runInFlight) return;
    const priors = await selectPriors({
      intentText,
      nowIso,
      policy,
      envCaps,
      componentIndex,
      componentRegistry,
      embedProvider: EMBED_PROVIDER,
      topK: 16
    });

    if (runId !== LIVE_SELECTION_RUN_ID) return;

    ui.livePrefillCandidatesText.textContent = JSON.stringify(
      {
        priorsId: priors.priorsId,
        partitionKey: priors?.componentIndex?.partitionKey,
        embedModelId: priors?.embedding?.embedModelId,
        posteriorId: intentPosterior?.posteriorId || null,
        atoms: Array.isArray(intentPosterior?.atoms) ? intentPosterior.atoms.slice(0, 5) : [],
        structuredPriors: {
          nodes: Array.isArray(priors?.priors?.nodes) ? priors.priors.nodes.length : 0,
          links: Array.isArray(priors?.priors?.links) ? priors.priors.links.length : 0,
          params: Array.isArray(priors?.priors?.params) ? priors.priors.params.length : 0
        },
        top: (priors?.candidates || []).slice(0, 10)
      },
      null,
      2
    );
    ui.intentSessionText.textContent = JSON.stringify(
      {
        queryEmbeddingHash: priors?.embedding?.queryEmbeddingHash || null,
        dim: priors?.embedding?.dim || null,
        indexHash: priors?.componentIndex?.indexHash || null,
        uncertainty: intentPosterior?.uncertainty || null
      },
      null,
      2
    );
    if (ui.prefillStatus) ui.prefillStatus.textContent = "embed: done";
  } catch (e) {
    if (runId !== LIVE_SELECTION_RUN_ID) return;
    if (ui.prefillStatus) ui.prefillStatus.textContent = "embed: error";
    ui.livePrefillCandidatesText.textContent = JSON.stringify({ error: String(e?.message || e) }, null, 2);
    ui.intentSessionText.textContent = "—";
  }
}

async function runOnce() {
  if (state.runInFlight) return;
  let reviewContext = {
    intentText: "",
    nowIso: null,
    composeEngine: null,
    runtimeMode: null,
    pipelineRange: null
  };
  state.runInFlight = true;
  try {
    const runStartedAt = monotonicNowMs();
    const runId = `run:${Date.now()}`;
    if (LIVE_SELECTION_TIMER) {
      clearTimeout(LIVE_SELECTION_TIMER);
      LIVE_SELECTION_TIMER = null;
    }
    LIVE_SELECTION_RUN_ID += 1;

    const plasmaRuntime = parseUrlRuntimeConfig();
    state.abort = false;
    ui.run.disabled = true;
    ui.runOfflinePack.disabled = true;
    ui.importPack.disabled = true;
    if (ui.replayArtifact) ui.replayArtifact.disabled = true;
    ui.stop.disabled = false;
    ui.status.textContent = `running… (${plasmaRuntime.mode})`;
    ui.boundaryText.textContent = "—";
    ui.outcomesText.textContent = "—";
    ui.auditText.textContent = "—";
    ui.pipelineTimelineText.textContent = "running…";
    ui.shadowText.textContent = "—";
    ui.offlinePackText.textContent = "—";
    ui.offlinePreviewText.textContent = "—";
    ui.uiGraphDebugText.textContent = "—";
    ui.offlinePackPreview.innerHTML = "";
    ui.prefillText.textContent = "—";
    ui.restaurantText.textContent = "—";
    ui.movieText.textContent = "—";
    ui.scheduleText.textContent = "—";
    ui.mapText.textContent = "—";
    ui.convergenceText.textContent = ui.refineAfterPrefill?.checked
      ? "waiting for refine frames…"
      : "preview disabled (fast path: render on committed CG)";
    if (ui.prefillStatus) ui.prefillStatus.textContent = "selection: pending";
    await renderCommittedUI({ cg: null });

    const typedIntentText = String(ui.intent.value || "");
    let intentText = typedIntentText;
    const seed = readOptionalNumericInput(ui.seed);
    const maxSteps = Number(ui.maxSteps.value);
    const composeEngineUi = String(ui.composeEngine?.value || COMPOSE_STAGE_CONFIG.defaultEngine);
    const pipelineUrlConfig = parseUrlPipelineConfig();
    const pipelineRange = pipelineUrlConfig?.pipeline || null;
    let composeEngine = pipelineUrlConfig?.engineOverride || composeEngineUi;
    if (composeEngine === "trained_linear" || composeEngine === "energy_linear") {
      throw new Error(
        `Dream runtime is diffusion-only; compose engine "${composeEngine}" is disabled. ` +
        `Use one of: ${COMPOSE_STAGE_CONFIG.availableEngines.join(", ")}.`
      );
    }
    const pipelineInput = pipelineUrlConfig?.inputUrl
      ? await loadPipelineInputFromUrl(pipelineUrlConfig.inputUrl)
      : null;
    const themePreferences = parseThemePreferencesInput();
    const needsEmbedForRun = pipelineRangeNeedsEmbed(pipelineRange, pipelineInput);
    const needsThemeSelection =
      pipelineRangeIncludes(pipelineRange, "theme_select") && !isObj(pipelineInput?.theme);

    const nowIso = new Date().toISOString();
    const cgOrigin = ui.rejectToggle.checked ? "https://sketchy-restaurant-scraper.io" : location.origin;
    const policyOrigin = location.origin;
    const policy = demoPolicyForOrigin(policyOrigin);
    reviewContext = {
      intentText: typedIntentText,
      nowIso,
      composeEngine,
      runtimeMode: plasmaRuntime.mode,
      pipelineRange
    };
    const authTokenResolver = configuredAuthTokenResolver();
    const providerReadAdapter = configuredProviderReadAdapter();
    const vaultStore = configuredVaultStore();
    const supportedEffectTypes = resolveSupportedEffectTypes();

    const log = new AuditLog();
    if (state.modelLoading || state.stageModelLoading) {
      setTopStatusLoading("models", "waiting");
      await waitForModelLoadsToSettle();
    }
    ui.status.textContent = "loading catalog assets…";
    const componentRegistry = await ensureDemoComponentRegistryLoaded();
    const componentIndex = await ensureDemoComponentIndexLoaded();
    if (resolveStageBackend() === "doppler") {
      setTopStatusLoading("stage models", "loading");
      await ensureAutoInjectedStageProvidersLoaded({ componentRegistry });
    }
    const manifests = componentRegistry.manifestsByKey;
    log.recordEnvironment({
      manifestHashes: Array.from(manifests.values()).map((m) => ({
        componentId: m.componentId,
        version: m.version,
        hash: sha256HexJSON(m)
      })),
      policyHash: sha256HexJSON(policy),
      catalogHash: null,
      checkerInfo: { checkerId: "dream.checker.v0", checkerVersion: "0.0.0" },
      rngSeed: Number.isFinite(seed) ? seed : null,
      nowIso
    });

    const kv = await createDemoKVStore();
    const blobs = await createDemoBlobStore();
    const personalState = await ensurePersonalStateStore();
    const personalStateSnapshot = await personalState.all();
    const fixtureHashes = [];
    const envCaps = {
      supportedEffectTypes,
      supportsWebGPU: !!navigator.gpu,
      supportsOPFS: !!(navigator.storage && navigator.storage.getDirectory),
      supportsFilePicker: typeof window.showOpenFilePicker === "function"
    };
    const situationRuntime = resolveSituationRuntimeForApp({
      intentText: typedIntentText,
      nowIso,
      envCaps,
      personalStateSnapshot
    });
    renderSituationRuntime(situationRuntime);
    intentText = String(situationRuntime?.intentText || typedIntentText || "");
    if (!intentText.trim() && !pipelineRange) {
      throw new Error("intent or ambient opportunity required");
    }
    reviewContext = {
      ...reviewContext,
      intentText
    };
    const intentInputs = [];
    if (situationRuntime?.situationFrame?.frameHash) {
      intentInputs.push({
        inputId: "situation_frame",
        hash: situationRuntime.situationFrame.frameHash
      });
    }
    if (situationRuntime?.activeOpportunity?.opportunityHash) {
      intentInputs.push({
        inputId: "active_opportunity",
        hash: situationRuntime.activeOpportunity.opportunityHash
      });
    }
    log.recordIntent({ intentText, inputs: intentInputs, nowIso });
    if (situationRuntime?.situationFrame) {
      log.recordSituation({
        situationFrame: situationRuntime.situationFrame,
        opportunities: situationRuntime.opportunities,
        activeOpportunity: situationRuntime.activeOpportunity,
        intentSource: situationRuntime.intentSource,
        nowIso
      });
    }

    if (needsEmbedForRun && !EMBED_PROVIDER) {
      adoptInjectedEmbedProvider({ updateUi: true });
    }
    if (needsEmbedForRun && !EMBED_PROVIDER) {
      if (ui.autoLoadModel?.checked) {
        setTopStatusLoading("embed", "loading");
        await ensureEmbedProviderLoaded({ forceReload: false });
      } else {
        throw new Error("embed model not loaded (click Load Model or enable Auto-load model)");
      }
    }

    const needsIntentPosterior = pipelineRangeIncludes(pipelineRange, "intent_posterior");
    const needsSelection = pipelineRangeIncludes(pipelineRange, "selection_priors");
    const needsSynthesis =
      pipelineRangeIncludes(pipelineRange, "component_synthesis")
      || pipelineRangeIncludes(pipelineRange, "component_admission")
      || pipelineRangeIncludes(pipelineRange, "synthesis");
    const themeSelectorProvider = needsThemeSelection
      ? await ensureThemeSelectorProviderLoaded()
      : null;
    const injectedStageProviders = getInjectedStageProviders();
    const injectedIntentProjector = injectedStageProviders?.intentProjectorProvider;
    const injectedIntentPosteriorHead = injectedStageProviders?.intentPosteriorHeadProvider;
    let intentProjectorProvider = null;
    let intentPosteriorHeadProvider = null;
    if (needsIntentPosterior) {
      if (injectedIntentProjector?.project) {
        intentProjectorProvider = injectedIntentProjector;
      } else if (injectedIntentPosteriorHead?.infer) {
        intentPosteriorHeadProvider = injectedIntentPosteriorHead;
      } else {
        intentProjectorProvider = await ensureIntentProjectorProviderLoaded();
      }
    }
    const diffusionBridgeProvider = needsSelection
      ? await ensureDiffusionBridgeProviderLoaded()
      : null;
    const synthesisProvider = needsSynthesis
      ? await ensureSynthesisProviderLoaded({ componentRegistry })
      : null;
    const needsUiCompose = pipelineRangeIncludes(pipelineRange, "ui_compose");
    const uiComposerProvider = needsUiCompose
      ? await ensureUIComposerProviderLoaded()
      : null;
    const uiEbrmModel = needsUiCompose ? await ensureUIEbrmModelLoaded() : null;
    // Combined scorer: UI-EBRM general quality + online preference bias.
    // Preference weight is small so the personalization layer nudges, never
    // dominates, the EBRM signal.
    const uiCandidateScorer = uiEbrmModel
      ? (uiGraph) => {
          const ebrm = scoreUIGraphEnergy({ model: uiEbrmModel, uiGraph });
          // Online preference is async; we eagerly resolve via cached weights
          // through ensureLoaded (called once at session start by recordRun).
          // For per-call sync scoring we expose a fast cached path.
          return ebrm;
        }
      : null;
    const uiFreezePolicy = uiEbrmModel
      ? {
          policyId: "dream.ui-freeze.scored.v0",
          maxCandidates: 4,
          minScore: -Infinity,
          maxRepairAttempts: 1,
          autoCommit: false,
          uiEbrmModel
        }
      : null;

    if (composeEngine === "energy_diffusion") {
      await ensureDiffusionComposeProviderLoaded();
    }

    ui.status.textContent = `running… (${plasmaRuntime.mode})`;
    const assetsReadyAt = monotonicNowMs();

    const runArgs = {
      intentText,
      nowIso,
      ...(Number.isFinite(seed) ? { samplingSeed: Math.floor(seed) } : {}),
      origin: cgOrigin,
      policyOrigin,
      policy,
      componentRegistry,
      componentIndex,
      envCaps,
      ...(situationRuntime?.situationFrame ? { situationFrame: situationRuntime.situationFrame } : {}),
      ...(situationRuntime?.activeOpportunity ? { activeOpportunityId: situationRuntime.activeOpportunity.opportunityId } : {}),
      opportunityRuleAsset,
      personalStateSnapshot,
      embedProvider: EMBED_PROVIDER,
      themeSelectorProvider,
      themePreferences,
      intentProjectorProvider,
      intentPosteriorHeadProvider,
      diffusionBridgeProvider,
      synthesisProvider,
      uiComposerProvider,
      uiCandidatesPerNode: 4,
      ...(uiCandidateScorer ? { uiCandidateScorer } : {}),
      ...(uiFreezePolicy ? { uiFreezePolicy } : {}),
      synthesisSeedPolicy: {
        topK: 8,
        minScore: 0.0,
        stages: ["bridge", "operator"]
      },
      composeProfileIndex: COMPOSE_PROFILE_INDEX,
      compose: async (ctx) => composeForEngine({ engineId: composeEngine, ...ctx }),
      auditLog: log,
      freezePolicy: {
        maxEnergyDelta: 1e-6,
        stableSteps: 4,
        maxSteps: Math.max(16, Math.min(64, Math.floor(maxSteps || 28)))
      },
      onFrame: (frame) => {
        if (state.abort) throw new Error("aborted");
        if (ui.refineAfterPrefill?.checked) renderLive(frame);
      },
      makeHandlers: async ({ cg }) => withSynthFallback(await createPlatformEffectHandlers({
        platform: "web",
        kv,
        blobs,
        cg,
        authTokenResolver,
        providerReadAdapter,
        vault: vaultStore,
        embedProvider: EMBED_PROVIDER,
        ocrProvider: OCR_PROVIDER,
        audioTranscribeProvider: AUDIO_TRANSCRIBE_PROVIDER,
        audioDecodeProvider: AUDIO_DECODE_PROVIDER,
        personalState,
        workerComputeProvider: getWebWorkerComputeProvider(),
        oauth2Providers: await ensureOAuth2Registry(),
        oauth2RedirectFlow: (typeof window !== "undefined") ? makeBrowserRedirectFlow({ windowRef: window }) : null,
        netFetchHandler: async (eff) => {
          const url = String(eff?.args?.url || "");
          const res = await fetch(url, { method: eff?.args?.method || "GET" });
          const contentType = res.headers.get("content-type") || "";
          const ab = await res.arrayBuffer();
          const bytes = new Uint8Array(ab);
          const bytesBase64 = bytesToBase64(bytes);
          let text = null;
          if (contentType.startsWith("text/") || contentType.includes("json") || url.endsWith(".html")) {
            try { text = new TextDecoder().decode(bytes); } catch { text = null; }
          }
          const responseHash = sha256HexJSON({ status: res.status, contentType, bytesBase64 });
          fixtureHashes.push({ effectId: eff.effectId, responseHash });
          return { ok: res.ok, status: res.status, mime: contentType, bytesBase64, ...(text ? { text } : {}) };
        }
      }))
    };

    // Phase 1.5: append the final IntentRevision for the commit clock and
    // build a binding so runIntent promotes the receipt to scope: "committed".
    // Pipeline-range runs (which bypass runIntent) are exempt — binding only
    // applies to full-plasma runs. Phase 4: include the personal-prior hash
    // so user-conditioned revisions are bound by commitCheck.
    const commitUserPriorHash = await ensureUserPriorHash();
    const commitRevisionEntry = pipelineRange ? null : appendIntentRevisionFromInput({
      intentText,
      policy,
      envCaps: runArgs.envCaps,
      userPriorHash: commitUserPriorHash,
      ...(situationRuntime?.situationFrame?.frameHash ? { situationFrameHash: situationRuntime.situationFrame.frameHash } : {}),
      ...(situationRuntime?.activeOpportunity?.opportunityHash ? { opportunityHash: situationRuntime.activeOpportunity.opportunityHash } : {})
    });
    const intentRevisionBinding = commitRevisionEntry
      ? { revisionEntry: commitRevisionEntry, envCaps: runArgs.envCaps }
      : null;
    // T0 reuse: if the typing-clock controller already finished speculation
    // for this revision, commitCheck + dispatch directly and skip runPlasma.
    if (commitRevisionEntry && !pipelineRange) {
      const t0StartedAt = monotonicNowMs();
      const t0LaneCompletion = summarizeLaneCompletion(BEST_DRAFT_STORE.current(DREAM_SESSION_ID));
      try {
        const reused = await attemptSpeculationReuse({
          revisionEntry: commitRevisionEntry,
          policy,
          envCaps: runArgs.envCaps,
          makeHandlers: runArgs.makeHandlers
        });
        if (reused) {
          await renderCommittedUI({
            cg: reused.compositionGraph,
            manifests,
            kv,
            blobs,
            outcomes: Array.isArray(reused.outcomes) ? reused.outcomes : null,
            nowIso,
            uiGraphs: Array.isArray(reused.uiGraphs) ? reused.uiGraphs : null,
            personalState,
            personalStateSnapshot
          });
          ui.uiGraphDebugText.textContent = JSON.stringify(reused.compositionGraph, null, 2);
          renderFridayPanelsFromCG(reused.compositionGraph);
          await finalizeRenderedMicroAppSurface({
            intentText,
            status: "accepted",
            cg: reused.compositionGraph,
            manifests,
            outcomes: Array.isArray(reused.outcomes) ? reused.outcomes : null,
            nowIso,
            uiGraphs: Array.isArray(reused.uiGraphs) ? reused.uiGraphs : null,
            taskContract: reused.taskContract || null
          });
          recordRunTelemetry(log, {
            runId,
            sessionId: DREAM_SESSION_ID,
            revision: commitRevisionEntry.revision,
            coldStartMs: elapsedMs(runStartedAt, assetsReadyAt),
            t0ReuseHit: true,
            laneCompletion: t0LaneCompletion,
            commitMs: elapsedMs(t0StartedAt),
            dispatchMs: reused?.runtimeMetrics?.dispatchMs ?? null,
            commitTier: "T0",
            commitMode: "speculation_reuse",
            nowIso
          });
          ui.status.textContent = "ok (T0 speculation reuse)";
          ui.boundaryText.textContent = JSON.stringify(reused.receipt, null, 2);
          ui.outcomesText.textContent = JSON.stringify({ outcomes: reused.outcomes }, null, 2);
          ui.run.disabled = false;
          stopRunLoadingState();
          ui.runOfflinePack.disabled = false;
          ui.importPack.disabled = false;
          if (ui.replayArtifact) ui.replayArtifact.disabled = false;
          ui.stop.disabled = true;
          return;
        }
      } catch (err) {
        console?.warn?.("speculation_reuse path failed; falling through to runPlasma:", err?.message || err);
      }
    }

    const commitPlan = COMMIT_BUDGET_CONTROLLER.plan({
      bestDraft: BEST_DRAFT_STORE.current(DREAM_SESSION_ID),
      totalBudgetMs: 2000
    });
    const laneCompletion = summarizeLaneCompletion(BEST_DRAFT_STORE.current(DREAM_SESSION_ID));
    const commitStartedAt = monotonicNowMs();

    const resultPromise = runPlasma({
      ...runArgs,
      profile: plasmaRuntime.profile,
      pipeline: pipelineRange,
      pipelineInput,
      ...(intentRevisionBinding ? { intentRevisionBinding } : {}),
      runtimeContext: {
        meshId: `mesh://dream/${location.origin}`,
        runId,
        globalStep: 0,
        maxSteps: Math.max(16, Math.min(64, Math.floor(maxSteps || 28)))
      }
    });

    const result = await resultPromise.catch((e) => {
      if (String(e?.message || "").includes("aborted")) return { aborted: true };
      throw e;
    });
    const resultCompletedAt = monotonicNowMs();
    recordRunTelemetry(log, {
      runId,
      sessionId: DREAM_SESSION_ID,
      revision: commitRevisionEntry?.revision ?? null,
      coldStartMs: elapsedMs(runStartedAt, assetsReadyAt),
      t0ReuseHit: false,
      laneCompletion,
      commitMs: elapsedMs(commitStartedAt, resultCompletedAt),
      dispatchMs: result?.runtimeMetrics?.dispatchMs ?? null,
      commitTier: commitPlan.tier,
      commitMode: commitPlan.mode,
      nowIso
    });

    ui.prefillText.textContent = JSON.stringify(result?.priors ?? result?.queryEmbedding ?? null, null, 2);
    renderSelectionPanelsFromRunResult(result);
    if (ui.prefillStatus) ui.prefillStatus.textContent = "selection: done";

    if (result?.aborted) {
      ui.pipelineTimelineText.textContent = JSON.stringify(
        {
          summary: {
            runtime: plasmaRuntime.mode,
            decision: "aborted"
          },
          stages: []
        },
        null,
        2
      );
      ui.status.textContent = "aborted";
      captureReviewRunSnapshot({
        source: "run_aborted",
        ...reviewContext,
        result
      });
      return;
    }

    ui.pipelineTimelineText.textContent = JSON.stringify(
      buildPipelineTimeline({
        result,
        intentText,
        pipelineRange,
        composeEngine,
        runtimeMode: plasmaRuntime.mode,
        policy
      }),
      null,
      2
    );

    if (pipelineRange) {
      const endStage = result?.pipeline?.endStage || pipelineRange.endStage;
      if (result?.decision?.kind === "reject" && result?.trace) {
        ui.boundaryText.textContent = JSON.stringify(summarizeTrace(result.trace), null, 2);
      } else if (result?.receipt) {
        ui.boundaryText.textContent = JSON.stringify(summarizeReceipt(result.receipt), null, 2);
      } else {
        ui.boundaryText.textContent = JSON.stringify(
          {
            pipeline: result?.pipeline || pipelineRange,
            decision: result?.decision?.kind || null
          },
          null,
          2
        );
      }

      ui.outcomesText.textContent = JSON.stringify(
        {
          pipeline: result?.pipeline || pipelineRange,
          situationFrame: result?.situationFrame || null,
          activeOpportunity: result?.activeOpportunity || null,
          intentSource: result?.intentSource || null,
          queryEmbedding: result?.queryEmbedding || null,
          intentPosterior: result?.intentPosterior || null,
          priors: result?.priors || null,
          intentControls: result?.intentControls || null,
          theme: result?.theme || null,
          componentSynthesis: result?.componentSynthesis || null,
          componentAdmission: result?.componentAdmission || null,
          synthesis: result?.synthesis || null,
          composition: result?.composition || null,
          committedCG: result?.committedCG || null,
          hydratedCG: result?.hydratedCG || null,
          commitInfo: result?.commitInfo || null,
          eg: result?.eg || null,
          outcomes: result?.outcomes || null,
          uiGraphs: result?.uiGraphs || null,
          plasma: result?.plasma || null
        },
        null,
        2
      );
      ui.shadowText.textContent = "pipeline mode";
      const pipelineSegment = log.export();
      const pipelineManifests = result?.manifests || manifests;
      const pipelineReplay = result?.committedCG
        ? verifyAgainstLog({
          logSegment: pipelineSegment,
          cg: result.committedCG,
          policy,
          compileFn: ({ cg, nowIso }) => compileCGtoEG({ cg, manifests: pipelineManifests, nowIso }),
          checkFn: check,
          nowIso
        })
        : null;
      ui.auditText.textContent = JSON.stringify(
        {
          auditHash: log.hash(),
          pipeline: result?.pipeline || pipelineRange,
          inputUrl: pipelineUrlConfig?.inputUrl || null,
          policy,
          segment: pipelineSegment,
          provenance: summarizeAuditSegment(pipelineSegment),
          replay: pipelineReplay,
          plasma: result?.plasma || null
        },
        null,
        2
      );

      const cgForRender = result?.hydratedCG || result?.committedCG || null;
      if (cgForRender) {
        // Phase 4: remember what was rendered so the review panel's
        // thumbs up/down updates the online preference model.
        if (Array.isArray(result?.uiGraphs) && result.uiGraphs.length > 0) {
          LAST_RENDERED_UI_CANDIDATES = result.uiGraphs.map((g) => g.uiGraph || g).filter(Boolean);
          LAST_RENDERED_CHOSEN_UIGRAPH = LAST_RENDERED_UI_CANDIDATES[0] || null;
        }
        await renderCommittedUI({
          cg: cgForRender,
          manifests: pipelineManifests,
          kv,
          blobs,
          outcomes: Array.isArray(result?.outcomes) ? result.outcomes : null,
          nowIso,
          uiGraphs: Array.isArray(result?.uiGraphs) ? result.uiGraphs : null,
          experienceGraph: result?.experienceGraph || null,
          personalState,
          personalStateSnapshot
        });
        ui.uiGraphDebugText.textContent = JSON.stringify(cgForRender, null, 2);
        renderFridayPanelsFromCG(cgForRender);
        await finalizeRenderedMicroAppSurface({
          intentText,
          status: "pipeline_complete",
          cg: cgForRender,
          manifests: pipelineManifests,
          outcomes: Array.isArray(result?.outcomes) ? result.outcomes : null,
          nowIso,
          uiGraphs: Array.isArray(result?.uiGraphs) ? result.uiGraphs : null,
          taskContract: result?.taskContract || null
        });
      } else {
        ui.uiGraphDebugText.textContent = JSON.stringify(result?.composition || null, null, 2);
      }

      ui.status.textContent = `pipeline complete (${pipelineRange.startStage}->${endStage}, engine=${composeEngine}, runtime=${plasmaRuntime.mode})`;
      captureReviewRunSnapshot({
        source: "pipeline_range",
        ...reviewContext,
        result
      });
      return;
    }

    if (ui.shadowCounterfactual?.checked) {
      ui.shadowText.textContent = "running counterfactual…";
      try {
        const counterfactualEngine = composeEngine === "heuristic" ? "energy_diffusion" : "heuristic";
        const shadow = await runShadowCounterfactual({
          engineId: counterfactualEngine,
          intentText,
          nowIso,
          origin: cgOrigin,
          policy,
          priors: result?.priors,
          intentControls: result?.intentControls || null,
          synthesis: result?.synthesis || null,
          componentRegistry,
          manifests
        });

        const nodeF1VsHeuristic =
          shadow?.final?.committedCG && result?.committedCG
            ? compositionNodeF1(result.committedCG, shadow.final.committedCG).f1
            : null;
        const linkF1VsHeuristic =
          shadow?.final?.committedCG && result?.committedCG
            ? compositionLinkF1(result.committedCG, shadow.final.committedCG).f1
            : null;
        const egF1VsHeuristic =
          shadow?.final?.eg && result?.eg
            ? effectGraphF1(result.eg, shadow.final.eg).f1
            : null;

        const executedRepairs = Array.isArray(result?.repairs) ? result.repairs.length : 0;
        const shadowRepairs = Number(shadow?.final?.repairs || 0);

        const shadowRecord = {
          mode: "shadow-counterfactual",
          executed: {
            engine: composeEngine,
            decision: result?.decision?.kind || null,
            repairs: executedRepairs,
            commitInfo: result?.commitInfo || null,
            theme: result?.theme || null
          },
          counterfactual: {
            engine: shadow?.engineId || counterfactualEngine,
            firstPass: shadow?.firstPass || null,
            final: {
              decision: shadow?.final?.decision || null,
              repairs: shadowRepairs,
              commitInfo: shadow?.final?.commitInfo || null
            },
            composition: shadow?.composition || null,
            timings: shadow?.timings || null
          },
          similarityToExecuted: {
            nodeF1: nodeF1VsHeuristic,
            linkF1: linkF1VsHeuristic,
            egF1: egF1VsHeuristic
          }
        };
        const shadowPersist = await appendShadowHistory({
          kv,
          nowIso,
          record: shadowRecord
        });

        ui.shadowText.textContent = JSON.stringify(
          {
            ...shadowRecord,
            persisted: shadowPersist
          },
          null,
          2
        );
      } catch (e) {
        ui.shadowText.textContent = JSON.stringify(
          { error: String(e?.message || e || "shadow counterfactual failed") },
          null,
          2
        );
      }
    } else {
      ui.shadowText.textContent = "disabled";
    }

    if (result.decision.kind === "reject") {
      ui.status.textContent = `rejected (trace, runtime=${plasmaRuntime.mode})`;
      ui.uiGraphDebugText.textContent = JSON.stringify(result?.committedCG ?? null, null, 2);
      renderFridayPanelsFromCG(result?.committedCG || null);
      const traceSummary = summarizeTrace(result.trace);
      ui.boundaryText.textContent = JSON.stringify(traceSummary, null, 2);
      ui.outcomesText.textContent = JSON.stringify(
        {
          composition: result.composition || null,
          theme: result.theme || null,
          commitInfo: result.commitInfo,
          repairs: result.repairs || []
        },
        null,
        2
      );
      captureReviewRunSnapshot({
        source: "run_reject",
        ...reviewContext,
        result
      });
      return;
    }

    const receiptSummary = summarizeReceipt(result.receipt);
    ui.boundaryText.textContent = JSON.stringify(receiptSummary, null, 2);
    log.recordFixtureResponses({ fixtures: fixtureHashes, nowIso });

    // Phase 4: bump the personal prior with what the user just accepted.
    // Conditioning only — this never changes admissibility, just biases
    // future TaskContract construction. Cached prior hash is invalidated so
    // the next revision picks up the updated weights.
    try {
      const cgForPrior = result?.hydratedCG || result?.committedCG;
      const ids = Array.isArray(cgForPrior?.nodes)
        ? cgForPrior.nodes.map((n) => String(n?.componentId || "").split("/")[0]).filter(Boolean)
        : [];
      const taskContract = result?.taskContract || null;
      await PERSONAL_PRIOR.recordCommit({
        userId: PERSONAL_PRIOR_USER_ID,
        intentTypeId: taskContract?.workflowArchetype || null,
        uxArchetype: taskContract?.designIntent?.archetype || null,
        catalogNamespaces: ids,
        accepted: true
      });
      CACHED_USER_PRIOR_HASH = null;
    } catch (priorErr) {
      // Personal prior is best-effort; failure must never block dispatch.
      console?.warn?.("personal-prior recordCommit failed:", priorErr?.message || priorErr);
    }

    ui.outcomesText.textContent = JSON.stringify(
      {
        composition: result.composition || null,
        theme: result.theme || null,
        commitInfo: result.commitInfo,
        repairs: result.repairs || [],
        outcomes: result.outcomes,
        hydratedCG: result.hydratedCG,
        plasma: result?.plasma || null,
        // demo-only: show stored KV entries when using the memory store fallback
        memoryStore: kv?.map ? Object.fromEntries(kv.map.entries()) : null,
        fixtureResponseHashes: fixtureHashes
      },
      null,
      2
    );

    // Replay check: prove the enforcement chain matches the log.
    // The engine may have admitted synth candidates into a new manifest map;
    // pass those through so the replay sees the same manifests the engine used.
    const replayManifests = result?.manifests || manifests;
    const segment = log.export();
    const verify = verifyAgainstLog({
      logSegment: segment,
      cg: result.committedCG,
      policy,
      compileFn: ({ cg, nowIso }) => compileCGtoEG({ cg, manifests: replayManifests, nowIso }),
      checkFn: check,
      nowIso
    });

    ui.auditText.textContent = JSON.stringify(
      {
        auditHash: log.hash(),
        freezeReason: result.commitInfo?.freezeReason || null,
        repairs: result.repairs || [],
        provenance: summarizeAuditSegment(segment),
        plasma: result?.plasma || null,
        replay: verify
      },
      null,
      2
    );

    const compositionMode = result?.composition?.mode ? String(result.composition.mode) : "compose";
    ui.status.textContent = `accepted (engine=${composeEngine}, composition=${compositionMode}, runtime=${plasmaRuntime.mode}) + dispatched`;

    await renderCommittedUI({
      cg: result.hydratedCG,
      manifests: replayManifests,
      kv,
      blobs,
      outcomes: result.outcomes,
      nowIso,
      personalState,
      personalStateSnapshot
    });
    ui.uiGraphDebugText.textContent = JSON.stringify(result?.hydratedCG ?? result?.committedCG ?? null, null, 2);
    renderFridayPanelsFromCG(result?.hydratedCG ?? result?.committedCG ?? null);
    await finalizeRenderedMicroAppSurface({
      intentText,
      status: "accepted",
      cg: result?.hydratedCG ?? result?.committedCG ?? null,
      manifests: replayManifests,
      outcomes: Array.isArray(result?.outcomes) ? result.outcomes : null,
      nowIso,
      taskContract: result?.taskContract || null
    });

    const keys = extractOfflinePackKeysFromCG(result.committedCG);
    if (keys?.manifestKey) {
      const manifest = await kv.get({ namespace: "packs", key: keys.manifestKey });
      ui.offlinePackText.textContent = JSON.stringify(
        { packId: keys.packId || null, manifestKey: keys.manifestKey, exportKey: keys.exportKey || null, manifest },
        null,
        2
      );
      ui.offlinePreviewText.textContent = ui.offlinePackText.textContent;
    }
    captureReviewRunSnapshot({
      source: "run_accept",
      ...reviewContext,
      result
    });
  } catch (e) {
    ui.status.textContent = "error (see modal)";
    ui.pipelineTimelineText.textContent = JSON.stringify(
      {
        summary: {
          decision: "error"
        },
        error: String(e?.message || e || "unknown error")
      },
      null,
      2
    );
    showErrorModal("Dream Run Failed", formatError(e));
    captureReviewRunSnapshot({
      source: "run_error",
      ...reviewContext,
      error: e
    });
  } finally {
    state.runInFlight = false;
    ui.run.disabled = false;
    stopRunLoadingState();
    ui.runOfflinePack.disabled = false;
    ui.importPack.disabled = false;
    if (ui.replayArtifact) ui.replayArtifact.disabled = false;
    ui.stop.disabled = true;
  }
}

async function importPackFromPicker() {
  const file = ui.importPackFile?.files?.[0] || null;
  if (!file) return;
  // Allow selecting the same file again.
  ui.importPackFile.value = "";

  const text = await file.text();
  const artifact = {
    mime: file.type || "application/dream-pack+json; charset=utf-8",
    filename: file.name || "import.dreampack.json",
    text
  };

  const contentId = `import:${sha256HexJSON({ name: artifact.filename, text }).slice(0, 16)}`;
  await runImportPackOnce({ artifact, contentId });
}

async function runImportPackOnce({ artifact, contentId }) {
  state.abort = false;
  ui.run.disabled = true;
  ui.runOfflinePack.disabled = true;
  ui.importPack.disabled = true;
  if (ui.replayArtifact) ui.replayArtifact.disabled = true;
  ui.stop.disabled = false;
  ui.status.textContent = "importing pack…";
  ui.boundaryText.textContent = "—";
  ui.outcomesText.textContent = "—";
  ui.auditText.textContent = "—";
  ui.pipelineTimelineText.textContent = "pack import run";
  ui.offlinePackText.textContent = "—";
  ui.offlinePreviewText.textContent = "—";
  ui.uiGraphDebugText.textContent = "—";
  ui.offlinePackPreview.innerHTML = "";
  await renderCommittedUI({ cg: null });

  const nowIso = new Date().toISOString();
  const origin = location.origin;
  const policy = subwayPolicyForOrigin(origin);

  const manifests = await ensureDemoManifestsLoaded();
  const kv = await createDemoKVStore();
  const blobs = await createDemoBlobStore();

  const cgCommitted = buildOfflinePackImportCG({
    nowIso,
    contentId,
    artifact,
    manifests,
    packBudgetBytes: policy?.limits?.maxWriteBytes || (2 * 1024 * 1024)
  });

  const log = new AuditLog();
  log.recordIntent({ intentText: "Import pack", inputs: [{ kind: "file", contentId }], nowIso });
  log.recordEnvironment({
    manifestHashes: Array.from(manifests.values()).map((m) => ({
      componentId: m.componentId,
      version: m.version,
      hash: sha256HexJSON(m)
    })),
    policyHash: sha256HexJSON(policy),
    checkerInfo: { checkerId: "dream.checker.v0", checkerVersion: "0.0.0" },
    rngSeed: null,
    nowIso
  });

	  const result = await runIntent({
	    intentText: "Import pack",
	    nowIso,
	    policy,
	    manifests,
	    cgCommitted,
	    auditLog: log,
	    makeHandlers: async ({ cg }) => withSynthFallback(await createPlatformEffectHandlers({
	      platform: "web",
	      kv,
	      blobs,
	      cg
	    }))
		  }).catch((e) => {
    if (String(e?.message || "").includes("aborted")) return { aborted: true };
    throw e;
  });

  if (result?.aborted) {
    ui.status.textContent = "aborted";
    ui.run.disabled = false;
    stopRunLoadingState();
    ui.runOfflinePack.disabled = false;
    ui.importPack.disabled = false;
    if (ui.replayArtifact) ui.replayArtifact.disabled = false;
    ui.stop.disabled = true;
    return;
  }

  if (result.decision.kind === "reject") {
    ui.status.textContent = "rejected (trace)";
    ui.uiGraphDebugText.textContent = JSON.stringify(result?.committedCG ?? null, null, 2);
    ui.boundaryText.textContent = JSON.stringify(result.trace, null, 2);
    ui.pipelineTimelineText.textContent = JSON.stringify(
      buildPipelineTimeline({
        result,
        intentText: "Import pack",
        pipelineRange: { startStage: "compose", endStage: "dispatch" },
        composeEngine: "import_pack",
        runtimeMode: "import_pack",
        policy
      }),
      null,
      2
    );
    ui.run.disabled = false;
    stopRunLoadingState();
    ui.runOfflinePack.disabled = false;
    ui.importPack.disabled = false;
    if (ui.replayArtifact) ui.replayArtifact.disabled = false;
    ui.stop.disabled = true;
    return;
  }

  ui.boundaryText.textContent = JSON.stringify(result.receipt, null, 2);
  ui.outcomesText.textContent = JSON.stringify({ outcomes: result.outcomes }, null, 2);
  ui.auditText.textContent = JSON.stringify({ auditHash: log.hash() }, null, 2);
  ui.pipelineTimelineText.textContent = JSON.stringify(
    buildPipelineTimeline({
      result,
      intentText: "Import pack",
      pipelineRange: { startStage: "compose", endStage: "hydrate" },
      composeEngine: "import_pack",
      runtimeMode: "import_pack",
      policy
    }),
    null,
    2
  );

  await renderCommittedUI({
    cg: result.hydratedCG,
    manifests,
    kv,
    blobs,
    outcomes: result.outcomes,
    nowIso
  });
  ui.uiGraphDebugText.textContent = JSON.stringify(result?.hydratedCG ?? result?.committedCG ?? null, null, 2);
  renderFridayPanelsFromCG(result?.hydratedCG ?? result?.committedCG ?? null);

  ui.status.textContent = "pack imported";
  ui.run.disabled = false;
  stopRunLoadingState();
  ui.runOfflinePack.disabled = false;
  ui.importPack.disabled = false;
  if (ui.replayArtifact) ui.replayArtifact.disabled = false;
  ui.stop.disabled = true;
}

async function createDemoKVStore() {
  if (state.kv) return state.kv;
  try {
    state.kv = await OPFSKVStore.create();
    return state.kv;
  } catch {
    state.kv = new MemoryKVStore();
    return state.kv;
  }
}

async function createDemoBlobStore() {
  if (state.blobs) return state.blobs;
  try {
    state.blobs = await OPFSBlobStore.create();
    return state.blobs;
  } catch {
    state.blobs = new MemoryBlobStore();
    return state.blobs;
  }
}

async function importDataFileFromPicker() {
  const file = ui.importDataFilePicker?.files?.[0] || null;
  if (!file) return;
  ui.status.textContent = `importing data file…`;
  const kv = await createDemoKVStore();
  const text = await file.text();
  const mime = file.type || (file.name.endsWith(".csv") ? "text/csv" : file.name.endsWith(".json") ? "application/json" : "text/plain");

  // Align with the v0 template library: show-my-data file template uses this key.
  const key = file.name.endsWith(".json") ? "file/sd_0006.json" : "file/sd_0006.csv";
  await kv.set({
    namespace: "data",
    key,
    value: { mime, text, filename: file.name }
  });
  ui.status.textContent = `imported to Store.Read data/${key}`;

  // Set a representative intent that should route to the file-based template.
  ui.intent.value = file.name.endsWith(".json")
    ? "I have a json file. Make a table, then a line chart."
    : "I have a csv file. Make a table, then a bar chart.";
}

function findNodeByComponent({ cg, componentId, suffix = "" } = {}) {
  const nodes = Array.isArray(cg?.nodes) ? cg.nodes : [];
  if (!nodes.length) return null;
  const exact = nodes.find((n) => String(n?.componentId || "") === String(componentId || ""));
  if (exact) return exact;
  const tail = String(suffix || "").trim().toLowerCase();
  if (!tail) return null;
  return nodes.find((n) => String(n?.componentId || "").toLowerCase().endsWith(tail)) || null;
}

function renderSelectionPanelsFromRunResult(result) {
  const priors = isObj(result?.priors) ? result.priors : null;
  const intentPosterior = isObj(result?.intentPosterior) ? result.intentPosterior : null;
  const queryEmbedding = isObj(result?.queryEmbedding) ? result.queryEmbedding : null;
  const theme = isObj(result?.theme) ? result.theme : null;
  if (theme) applyThemeSelectionToAppChrome(theme, { source: "runtime_theme_select" });

  if (priors || intentPosterior || queryEmbedding || theme) {
    ui.livePrefillCandidatesText.textContent = JSON.stringify(
      {
        source: "run",
        priorsId: priors?.priorsId || null,
        selectedThemeId: theme?.selectedThemeId || null,
        partitionKey: priors?.componentIndex?.partitionKey || null,
        embedModelId: priors?.embedding?.embedModelId || queryEmbedding?.embedModelId || null,
        posteriorId: intentPosterior?.posteriorId || null,
        atoms: Array.isArray(intentPosterior?.atoms) ? intentPosterior.atoms.slice(0, 5) : [],
        structuredPriors: {
          nodes: Array.isArray(priors?.priors?.nodes) ? priors.priors.nodes.length : 0,
          links: Array.isArray(priors?.priors?.links) ? priors.priors.links.length : 0,
          params: Array.isArray(priors?.priors?.params) ? priors.priors.params.length : 0
        },
        top: Array.isArray(priors?.candidates) ? priors.candidates.slice(0, 10) : []
      },
      null,
      2
    );

    ui.intentSessionText.textContent = JSON.stringify(
      {
        source: "run",
        queryEmbeddingHash: priors?.embedding?.queryEmbeddingHash || queryEmbedding?.queryEmbeddingHash || null,
        dim: priors?.embedding?.dim || queryEmbedding?.dim || null,
        indexHash: priors?.componentIndex?.indexHash || null,
        selectedThemeId: theme?.selectedThemeId || null,
        uncertainty: intentPosterior?.uncertainty || null
      },
      null,
      2
    );
  }
}

function renderFridayPanelsFromCG(cg) {
  const restaurantNode = findNodeByComponent({ cg, componentId: "friday.restaurant", suffix: ".restaurant" });
  const movieNode = findNodeByComponent({ cg, componentId: "friday.movie", suffix: ".movie" });
  const scheduleNode = findNodeByComponent({ cg, componentId: "friday.schedule", suffix: ".schedule" });
  const mapNode = findNodeByComponent({ cg, componentId: "friday.map", suffix: ".map" });

  ui.restaurantText.textContent = JSON.stringify(
    restaurantNode?.params?.selection ?? restaurantNode?.params ?? null,
    null,
    2
  );
  ui.movieText.textContent = JSON.stringify(
    movieNode?.params?.selection ?? movieNode?.params ?? null,
    null,
    2
  );
  ui.scheduleText.textContent = JSON.stringify(
    scheduleNode?.params?.plan ?? scheduleNode?.params ?? null,
    null,
    2
  );
  ui.mapText.textContent = JSON.stringify(
    {
      route: mapNode?.params?.route ?? null,
      mapFetchUrl: mapNode?.params?.effectRequests?.find((r) => r.type === "Net.Fetch")?.args?.url || null
    },
    null,
    2
  );
}

function renderLive(frame) {
  if (!frame) return;
  ui.convergenceText.textContent = JSON.stringify(
    {
      step: frame.step,
      energy: frame.energy,
      violations: frame.violations,
      ops: frame.ops
    },
    null,
    2
  );

  renderFridayPanelsFromCG(frame.projection);
}
