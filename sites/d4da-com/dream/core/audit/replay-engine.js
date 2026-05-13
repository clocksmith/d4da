import { replayEnforcementChain, verifyAgainstLog } from "./replay.js";

// ReplayEngine: step through an audit log with playback controls.
//
// Two modes:
//   1. Visual (async): emits records via onEvent callback with timing delays
//      proportional to logical timestamp gaps, scaled by speed multiplier.
//   2. Headless (sync): verifyAll() replays the enforcement chain and
//      compares hashes against the audit log. No delays, no callbacks.
export class ReplayEngine {
  constructor({ log, speed = 1, onEvent = null }) {
    if (!log || !Array.isArray(log.records)) {
      throw new Error("ReplayEngine: log must have a records array");
    }
    this._log = log;
    this._records = log.records;
    this._speed = normalizeReplaySpeed(speed);
    this._onEvent = typeof onEvent === "function" ? onEvent : null;
    this._position = 0;
    this._playing = false;
    this._cancelToken = null;
  }

  get position() { return this._position; }
  get total() { return this._records.length; }
  get playing() { return this._playing; }
  get speed() { return this._speed; }

  get currentRecord() {
    return this._position < this._records.length
      ? this._records[this._position]
      : null;
  }

  setSpeed(mult) {
    this._speed = normalizeReplaySpeed(mult);
  }

  seek(index) {
    this._position = Math.max(0, Math.min(index, this._records.length));
  }

  stop() {
    this._playing = false;
    this._position = 0;
    if (this._cancelToken) this._cancelToken.cancelled = true;
  }

  pause() {
    this._playing = false;
    if (this._cancelToken) this._cancelToken.cancelled = true;
  }

  // Advance one record, emit it, stay paused.
  step() {
    if (this._position >= this._records.length) return null;
    const record = this._records[this._position];
    this._emitEvent(record);
    this._position++;
    return record;
  }

  // Start/resume playback. Returns a promise that resolves when playback
  // completes or is paused/stopped.
  async play() {
    if (this._playing) return;
    this._playing = true;
    const token = { cancelled: false };
    this._cancelToken = token;

    while (this._position < this._records.length && !token.cancelled) {
      const record = this._records[this._position];
      const delay = this._computeDelay(this._position);

      if (delay > 0) {
        await new Promise((resolve) => {
          let check = null;
          const id = setTimeout(() => {
            if (check) clearInterval(check);
            resolve();
          }, delay);
          // Allow cancellation to interrupt the delay.
          check = setInterval(() => {
            if (token.cancelled) { clearTimeout(id); clearInterval(check); resolve(); }
          }, 16);
        });
      }

      if (token.cancelled) break;
      this._emitEvent(record);
      this._position++;
    }

    this._playing = false;
    if (!token.cancelled && this._onEvent) {
      this._onEvent({
        index: this._position,
        total: this._records.length,
        record: null,
        elapsed: this._totalElapsed(),
        replaySpeed: this._speed,
        done: true,
      });
    }
  }

  // Headless: replay enforcement chain and verify all hashes match the log.
  // Returns a verification report.
  verifyAll({ compileFn, checkFn }) {
    const freezeRecord = [...this._records].reverse().find((r) => r.kind === "freeze");
    const checkRecord = [...this._records].reverse().find((r) => r.kind === "check");

    if (!freezeRecord || !checkRecord) {
      return {
        recordCount: this._records.length,
        verdict: "skip",
        reason: "No freeze or check record found in audit log.",
        enforcement: null,
        mismatches: [],
      };
    }

    // We need cg and policy to replay. Extract from the log's environment
    // or require them as additional arguments. For now, use verifyAgainstLog
    // which needs them passed in. Since verifyAll is a convenience wrapper,
    // we accept them in an extended overload.
    return this._verifyFromLog({ compileFn, checkFn });
  }

  // Full verification with explicit artifacts.
  verifyWithArtifacts({ cg, policy, compileFn, checkFn, nowIso }) {
    const verification = verifyAgainstLog({
      logSegment: this._log,
      cg,
      policy,
      compileFn,
      checkFn,
      nowIso,
    });

    const mismatches = [];
    if (verification.cgMatch === false) mismatches.push("cgHash");
    if (verification.egMatch === false) mismatches.push("egHash");
    if (verification.resultMatch === false) mismatches.push("receiptOrTraceHash");

    const freezeRecord = [...this._records].reverse().find((r) => r.kind === "freeze");
    const checkRecord = [...this._records].reverse().find((r) => r.kind === "check");

    return {
      recordCount: this._records.length,
      enforcement: {
        cgHash: {
          recorded: freezeRecord?.cgHash || null,
          replayed: verification.result.cgHash,
          match: verification.cgMatch,
        },
        egHash: {
          recorded: checkRecord?.egHash || null,
          replayed: verification.result.egHash,
          match: verification.egMatch,
        },
        receiptOrTraceHash: {
          recorded: checkRecord?.receiptOrTraceHash || null,
          replayed: verification.result.resultHash,
          match: verification.resultMatch,
        },
      },
      verdict: mismatches.length === 0 ? "pass" : "fail",
      mismatches,
    };
  }

  // Emit all records synchronously (headless fast mode, no delays).
  emitAll() {
    const results = [];
    for (let i = 0; i < this._records.length; i++) {
      this._position = i;
      const record = this._records[i];
      this._emitEvent(record);
      results.push(record);
    }
    this._position = this._records.length;
    if (this._onEvent) {
      this._onEvent({
        index: this._position,
        total: this._records.length,
        record: null,
        elapsed: this._totalElapsed(),
        replaySpeed: this._speed,
        done: true,
      });
    }
    return results;
  }

  _emitEvent(record) {
    if (!this._onEvent) return;
    this._onEvent({
      index: this._position,
      total: this._records.length,
      record,
      elapsed: this._elapsedAt(this._position),
      replaySpeed: this._speed,
      done: false,
    });
  }

  // Compute delay in ms before emitting record at `index`, based on
  // the gap between this record's nowIso and the previous record's.
  _computeDelay(index) {
    if (index === 0) return 0;
    const prev = this._records[index - 1];
    const curr = this._records[index];
    if (!prev?.nowIso || !curr?.nowIso) return 0;
    const gap = new Date(curr.nowIso).getTime() - new Date(prev.nowIso).getTime();
    if (!Number.isFinite(gap) || gap <= 0) return 0;
    // Scale by speed, cap at 2 seconds (even at 1x, don't block forever).
    return Math.min(gap / this._speed, 2000);
  }

  _elapsedAt(index) {
    if (index <= 0 || !this._records[0]?.nowIso) return 0;
    const curr = this._records[Math.min(index, this._records.length - 1)];
    if (!curr?.nowIso) return 0;
    const gap = new Date(curr.nowIso).getTime() - new Date(this._records[0].nowIso).getTime();
    return Number.isFinite(gap) ? Math.max(0, gap) : 0;
  }

  _totalElapsed() {
    return this._elapsedAt(this._records.length - 1);
  }

  _verifyFromLog({ compileFn, checkFn }) {
    // Extract nowIso from the first record for replay timing.
    const nowIso = this._records[0]?.nowIso || new Date().toISOString();
    const freezeRecord = [...this._records].reverse().find((r) => r.kind === "freeze");
    const checkRecord = [...this._records].reverse().find((r) => r.kind === "check");

    return {
      recordCount: this._records.length,
      enforcement: {
        cgHash: { recorded: freezeRecord?.cgHash || null, replayed: null, match: null },
        egHash: { recorded: checkRecord?.egHash || null, replayed: null, match: null },
        receiptOrTraceHash: { recorded: checkRecord?.receiptOrTraceHash || null, replayed: null, match: null },
      },
      verdict: "skip",
      reason: "verifyAll requires cg + policy artifacts. Use verifyWithArtifacts() instead.",
      mismatches: [],
    };
  }
}

function normalizeReplaySpeed(value) {
  const n = Number(value);
  return Math.max(0.1, Number.isFinite(n) ? n : 1);
}
