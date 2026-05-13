const TRAINING_MODE_STORAGE_KEY = "dream.training-mode.enabled.v1";

let _ui = null;
let _state = null;

function isObj(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function readStoredEnabled() {
  try {
    return localStorage.getItem(TRAINING_MODE_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function writeStoredEnabled(enabled) {
  try {
    localStorage.setItem(TRAINING_MODE_STORAGE_KEY, enabled ? "1" : "0");
  } catch {}
}

function statusEndpoint() {
  try {
    return new URL("../api/training-mode/status", window.location.href).toString();
  } catch {
    return "/dream/api/training-mode/status";
  }
}

function eventEndpoint() {
  try {
    return new URL("../api/training-mode/event", window.location.href).toString();
  } catch {
    return "/dream/api/training-mode/event";
  }
}

function serverAvailable() {
  return false;
}

export function initTrainingMode(ui, state) {
  _ui = ui;
  _state = state;
  if (!_state.trainingMode) {
    _state.trainingMode = {
      enabled: readStoredEnabled(),
      serverEnabled: false,
      serverReachable: false,
      eventCount: 0,
      lastEvent: null,
      lastError: null,
      eventDir: null
    };
  }
  if (_ui.trainingModeEnabled) {
    _ui.trainingModeEnabled.checked = !!_state.trainingMode.enabled;
  }
}

export function trainingModeEnabled() {
  return !!_state?.trainingMode?.enabled;
}

export function renderTrainingModePanel() {
  if (!_ui || !_state?.trainingMode) return;
  const tm = _state.trainingMode;
  if (_ui.trainingModeEnabled) _ui.trainingModeEnabled.checked = !!tm.enabled;
  if (_ui.trainingModeStatus) {
    const server = tm.serverReachable ? (tm.serverEnabled ? "server:on" : "server:off") : "server:unavailable";
    const last = tm.lastEvent?.eventType ? `${tm.lastEvent.eventType}:${tm.lastEvent.eventId || "recorded"}` : "none";
    _ui.trainingModeStatus.textContent = `training: ${tm.enabled ? "on" : "off"} • ${server} • events=${Number(tm.eventCount || 0)} • last=${last}`;
  }
  if (_ui.trainingModeText) {
    _ui.trainingModeText.textContent = JSON.stringify({
      enabled: !!tm.enabled,
      serverReachable: !!tm.serverReachable,
      serverEnabled: !!tm.serverEnabled,
      captureDir: tm.captureDir || null,
      eventDir: tm.eventDir || null,
      eventCount: Number(tm.eventCount || 0),
      lastEvent: isObj(tm.lastEvent) ? tm.lastEvent : null,
      lastError: tm.lastError || null
    }, null, 2);
  }
}

export async function syncTrainingModeFromServer() {
  if (!serverAvailable() || !_state?.trainingMode) {
    renderTrainingModePanel();
    return null;
  }
  try {
    const res = await fetch(statusEndpoint(), { method: "GET" });
    const body = await res.json();
    if (!res.ok || body?.ok === false) throw new Error(body?.error || `training mode status failed (${res.status})`);
    _state.trainingMode.serverReachable = true;
    _state.trainingMode.serverEnabled = !!body.enabled;
    _state.trainingMode.eventDir = body.eventDir || null;
    _state.trainingMode.captureDir = body.captureDir || null;
    if (_state.trainingMode.enabled && !body.enabled) {
      return setTrainingModeEnabled(true);
    }
    if (body.enabled && !_state.trainingMode.enabled) {
      _state.trainingMode.enabled = true;
      writeStoredEnabled(true);
    }
    _state.trainingMode.lastError = null;
    renderTrainingModePanel();
    return body;
  } catch (err) {
    _state.trainingMode.serverReachable = false;
    _state.trainingMode.lastError = err?.message || String(err);
    renderTrainingModePanel();
    return null;
  }
}

export async function setTrainingModeEnabled(enabled) {
  if (!_state?.trainingMode) return null;
  _state.trainingMode.enabled = !!enabled;
  writeStoredEnabled(_state.trainingMode.enabled);
  if (_ui?.trainingModeEnabled) _ui.trainingModeEnabled.checked = _state.trainingMode.enabled;
  if (!serverAvailable()) {
    renderTrainingModePanel();
    return null;
  }
  try {
    const res = await fetch(statusEndpoint(), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ enabled: _state.trainingMode.enabled })
    });
    const body = await res.json();
    if (!res.ok || body?.ok === false) throw new Error(body?.error || `training mode update failed (${res.status})`);
    _state.trainingMode.serverReachable = true;
    _state.trainingMode.serverEnabled = !!body.enabled;
    _state.trainingMode.eventDir = body.eventDir || null;
    _state.trainingMode.captureDir = body.captureDir || null;
    _state.trainingMode.lastError = null;
    renderTrainingModePanel();
    return body;
  } catch (err) {
    _state.trainingMode.serverReachable = false;
    _state.trainingMode.lastError = err?.message || String(err);
    renderTrainingModePanel();
    return null;
  }
}

export async function recordTrainingModeEvent({ eventType, targetFamilies = [], payload = {}, context = {} } = {}) {
  if (!trainingModeEnabled()) return null;
  if (!_state?.trainingMode) return null;
  if (!serverAvailable()) {
    _state.trainingMode.lastError = "server unavailable";
    renderTrainingModePanel();
    return null;
  }
  try {
    const body = {
      eventType,
      targetFamilies,
      payload,
      context: {
        url: String(window.location?.href || ""),
        ...context
      }
    };
    const res = await fetch(eventEndpoint(), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body)
    });
    const parsed = await res.json();
    if (!res.ok || parsed?.ok === false) throw new Error(parsed?.error || `training event failed (${res.status})`);
    _state.trainingMode.serverReachable = true;
    _state.trainingMode.serverEnabled = !!parsed?.trainingMode?.enabled;
    _state.trainingMode.eventDir = parsed?.trainingMode?.eventDir || _state.trainingMode.eventDir || null;
    _state.trainingMode.captureDir = parsed?.trainingMode?.captureDir || _state.trainingMode.captureDir || null;
    _state.trainingMode.eventCount = Number(_state.trainingMode.eventCount || 0) + 1;
    _state.trainingMode.lastEvent = {
      eventType: parsed?.event?.eventType || eventType,
      eventId: parsed?.event?.eventId || null,
      relativePath: parsed?.event?.relativePath || null,
      targetFamilies: parsed?.event?.targetFamilies || targetFamilies
    };
    _state.trainingMode.lastError = null;
    renderTrainingModePanel();
    return parsed;
  } catch (err) {
    _state.trainingMode.lastError = err?.message || String(err);
    renderTrainingModePanel();
    return null;
  }
}
