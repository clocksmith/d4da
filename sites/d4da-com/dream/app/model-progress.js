const MODEL_LOAD_EVENT_LIMIT = 24;
const MODEL_LOAD_STAGE_LABELS = Object.freeze({
  init: "initializing",
  loading: "loading",
  load: "loading",
  tokenizer: "tokenizer",
  shard: "loading shards",
  weights: "loading weights",
  device: "initializing gpu",
  compat: "compatibility retry",
  complete: "complete",
  ready: "ready"
});

let _ui = null;
let _state = null;

export function initModelProgress(ui, state) {
  _ui = ui;
  _state = state;
}

export function normalizeModelLoadStage(stage) {
  const raw = String(stage || "loading").trim().toLowerCase();
  if (!raw) return "loading";
  if (MODEL_LOAD_STAGE_LABELS[raw]) return MODEL_LOAD_STAGE_LABELS[raw];
  return raw.replace(/[_-]+/g, " ");
}

function sanitizeModelLoadMessage(message) {
  const raw = String(message || "").replace(/\s+/g, " ").trim();
  if (!raw) return "";
  if (raw.length <= 120) return raw;
  return `${raw.slice(0, 117)}...`;
}

export function normalizeProgressUnit(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  if (n >= 0 && n <= 1) return n;
  if (n > 1 && n <= 100) return n / 100;
  return null;
}

function parseProgressFromModelLoadMessage(message) {
  const raw = String(message || "");
  if (!raw) return null;
  const match = raw.match(/\b(?:scored|loaded|processed)\s+(\d+)\s*\/\s*(\d+)\b/i) || raw.match(/\b(\d+)\s*\/\s*(\d+)\b/);
  if (!match) return null;
  const done = Number(match[1]);
  const total = Number(match[2]);
  if (!Number.isFinite(done) || !Number.isFinite(total) || total <= 0) return null;
  if (done < 0) return null;
  const unit = done / total;
  if (unit < 0) return 0;
  if (unit > 1) return 1;
  return unit;
}

export function normalizeModelLoadProgressInfo(info = {}) {
  const message = sanitizeModelLoadMessage(info.message);
  let progress = normalizeProgressUnit(info.progress);
  const inferredProgress = parseProgressFromModelLoadMessage(message);
  if (inferredProgress != null && (progress == null || inferredProgress > progress)) {
    progress = inferredProgress;
  }
  return {
    stage: normalizeModelLoadStage(info.stage),
    progress,
    message
  };
}

export function formatStatusProgress(progress) {
  return progress != null ? ` ${Math.round(progress * 100)}%` : "";
}

function nowClockStamp() {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, "0");
  const mm = String(now.getMinutes()).padStart(2, "0");
  const ss = String(now.getSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}

export function renderModelLoadFeed() {
  if (!_ui.modelLoadFeed) return;
  if (!Array.isArray(_state.modelLoadEvents) || !_state.modelLoadEvents.length) {
    _ui.modelLoadFeed.textContent = "load timeline: idle";
    return;
  }
  const statusPrefix = { start: ">>", done: "OK", error: "ER", info: ".." };
  _ui.modelLoadFeed.textContent = _state.modelLoadEvents
    .map((event) => {
      const progressText = event.progress != null ? ` ${Math.round(event.progress * 100)}%` : "";
      const messageText = event.message ? ` - ${event.message}` : "";
      const prefix = statusPrefix[event.status] || "..";
      return `${event.time} ${prefix} [${event.scope}] ${event.stage}${progressText}${messageText}`;
    })
    .join("\n");
}

export function pushModelLoadEvent({ scope = "embed", stage = "loading", progress = null, message = "", status = "info" } = {}) {
  const normalized = {
    time: nowClockStamp(),
    scope: String(scope || "embed"),
    stage: normalizeModelLoadStage(stage),
    progress: normalizeProgressUnit(progress),
    message: sanitizeModelLoadMessage(message),
    status: String(status || "info")
  };
  const dedupeKey = [
    normalized.scope,
    normalized.stage,
    normalized.progress == null ? "na" : String(Math.round(normalized.progress * 100)),
    normalized.message,
    normalized.status
  ].join("|");
  const last = _state.modelLoadEvents[_state.modelLoadEvents.length - 1];
  if (last && last.dedupeKey === dedupeKey) return;
  _state.modelLoadEvents.push({ ...normalized, dedupeKey });
  if (_state.modelLoadEvents.length > MODEL_LOAD_EVENT_LIMIT) {
    _state.modelLoadEvents = _state.modelLoadEvents.slice(-MODEL_LOAD_EVENT_LIMIT);
  }
  renderModelLoadFeed();
}

export function setTopStatusLoading(scope, stage, progress = null) {
  if (!_ui.status) return;
  const scopeLabel = String(scope || "model");
  const stageLabel = normalizeModelLoadStage(stage);
  _ui.status.textContent = `loading ${scopeLabel}: ${stageLabel}${formatStatusProgress(progress)}`;
}

export function createStageModelProgressHandler(scope) {
  return (info) => {
    if (!info || typeof info !== "object") return;
    const normalized = normalizeModelLoadProgressInfo(info);
    const progressText = formatStatusProgress(normalized.progress);
    if (_ui.prefillStatus) {
      _ui.prefillStatus.textContent = `${scope}: ${normalized.stage}${progressText}`;
    }
    if (_state.runInFlight || _state.modelLoading || _state.stageModelLoading) {
      setTopStatusLoading(scope, normalized.stage, normalized.progress);
    }
    pushModelLoadEvent({
      scope,
      stage: normalized.stage,
      progress: normalized.progress,
      message: normalized.message,
      status: "info"
    });
  };
}
