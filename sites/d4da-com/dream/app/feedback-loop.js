const FEEDBACK_LOOP_DEFAULT_DOWNLOAD_DIR = "assets/training/feedback-inbox/v0";
const FEEDBACK_LOOP_DEFAULT_SUBSET = "all";
const FEEDBACK_LOOP_DEFAULT_STATE_FILE = ".dream/feedback-loop.state.json";
const FEEDBACK_LOOP_DEFAULT_INTERVAL_SECONDS = 120;
const FEEDBACK_LOOP_VALID_SUBSETS = Object.freeze(["intent", "bridge", "synthesis", "compose", "all"]);

let _ui = null;

export function initFeedbackLoop(ui) {
  _ui = ui;
}

function normalizeFeedbackLoopDownloadsDir(rawValue) {
  return String(rawValue || "").trim() || FEEDBACK_LOOP_DEFAULT_DOWNLOAD_DIR;
}

function normalizeFeedbackLoopStateFile(rawValue) {
  return String(rawValue || "").trim() || FEEDBACK_LOOP_DEFAULT_STATE_FILE;
}

export function feedbackLoopSubsetFromUi() {
  const raw = String(_ui.feedbackLoopSubset?.value || FEEDBACK_LOOP_DEFAULT_SUBSET).trim().toLowerCase();
  return FEEDBACK_LOOP_VALID_SUBSETS.includes(raw) ? raw : FEEDBACK_LOOP_DEFAULT_SUBSET;
}

function feedbackLoopWatchIntervalFromUi() {
  const n = Number(_ui.feedbackLoopWatchInterval?.value);
  if (!Number.isFinite(n)) return FEEDBACK_LOOP_DEFAULT_INTERVAL_SECONDS;
  return Math.max(5, Math.floor(n));
}

function feedbackLoopDownloadDirFromUi() {
  return normalizeFeedbackLoopDownloadsDir(_ui.feedbackLoopDownloadsDir?.value);
}

function feedbackLoopStateFileFromUi() {
  return normalizeFeedbackLoopStateFile(_ui.feedbackLoopStateFile?.value);
}

function quoteShellArg(value) {
  const safe = String(value || "").replace(/\\/g, "\\\\").replace(/"/g, "\\\"");
  return `"${safe}"`;
}

export function buildFeedbackLoopCommands() {
  const dir = feedbackLoopDownloadDirFromUi();
  const subset = feedbackLoopSubsetFromUi();
  const interval = feedbackLoopWatchIntervalFromUi();
  const stateFile = feedbackLoopStateFileFromUi();
  const quotedDir = quoteShellArg(dir);
  const quotedStateFile = quoteShellArg(stateFile);
  return {
    once: `npm run feedback:once -- --download-dir ${quotedDir} --state-file ${quotedStateFile} --subset ${subset}`,
    watch: `npm run feedback:watch -- --download-dir ${quotedDir} --state-file ${quotedStateFile} --subset ${subset} --interval-seconds ${interval}`,
    status: `npm run feedback:status -- --state-file ${quotedStateFile}`
  };
}

export function renderFeedbackLoopPanel() {
  if (!_ui) return;
  const commands = buildFeedbackLoopCommands();
  if (_ui.feedbackLoopOnceCommand) _ui.feedbackLoopOnceCommand.textContent = commands.once;
  if (_ui.feedbackLoopWatchCommand) _ui.feedbackLoopWatchCommand.textContent = commands.watch;
  if (_ui.feedbackLoopStatusCommand) _ui.feedbackLoopStatusCommand.textContent = commands.status;
  if (_ui.feedbackLoopStatus) {
    const stateFile = feedbackLoopStateFileFromUi();
    _ui.feedbackLoopStatus.textContent = `feedback loop: ready • state=${stateFile}`;
  }
}

export async function copyFeedbackLoopCommand(command) {
  const value = String(command || "").trim();
  if (!value) return;
  const statusEl = _ui.feedbackLoopStatus;
  try {
    if (window.navigator?.clipboard?.writeText) {
      await window.navigator.clipboard.writeText(value);
      if (statusEl) statusEl.textContent = "feedback loop: command copied";
      return;
    }
  } catch (err) {
    if (statusEl) statusEl.textContent = `feedback loop: copy blocked (${err?.message || "unknown"})`;
  }
  if (typeof window.prompt === "function") {
    window.prompt("Copy this command", value);
    if (statusEl) statusEl.textContent = "feedback loop: copy opened in prompt";
    return;
  }
  if (statusEl) statusEl.textContent = "feedback loop: clipboard not available";
}
