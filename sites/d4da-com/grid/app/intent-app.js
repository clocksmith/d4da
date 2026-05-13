import { applySceneSpec } from '../engine/scene-spec.js';
import { validateSpec } from '../dream/validate.js';

const STATUS_IDLE = 'ready. describe a scene, paste an image, or drop a file.';

export class IntentApp {
  constructor({ scene, runtime, els, autoRun = true, autoRunDelayMs = 900 }) {
    this.scene = scene;
    this.runtime = runtime;
    this.els = els;
    this.autoRun = autoRun;
    this.autoRunDelayMs = autoRunDelayMs;
    this.attachments = [];
    this.running = false;
    this.aborted = false;
    this.pendingAutoRun = false;
    this.lastRunKey = '';
    this.recognition = null;
    this.recognizing = false;
    this.lastSpec = null;
    this.lastReceipt = null;

    this.bind();
    this.setStatus(STATUS_IDLE);
    this.renderAttachments();
  }

  bind() {
    const { intent, runBtn, stopBtn, attachBtn, voiceBtn, specBtn, fileInput, dropZone, panel, toggle } = this.els;
    if (specBtn) specBtn.addEventListener('click', () => panel.classList.toggle('show-spec'));

    runBtn.addEventListener('click', () => this.run({ manual: true }));
    stopBtn.addEventListener('click', () => this.stop());

    intent.addEventListener('keydown', (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); this.run({ manual: true }); }
    });
    intent.addEventListener('input', () => this.handleIntentInput('typing'));

    attachBtn.addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', (e) => {
      for (const f of e.target.files) this.ingestFile(f);
      fileInput.value = '';
    });

    voiceBtn.addEventListener('click', () => this.toggleVoice());

    panel.addEventListener('paste', (e) => this.handlePaste(e));
    document.addEventListener('paste', (e) => {
      if (document.activeElement === intent) return;
      this.handlePaste(e);
    });

    dropZone.addEventListener('dragover', (e) => { e.preventDefault(); dropZone.classList.add('drag-over'); });
    dropZone.addEventListener('dragleave', () => dropZone.classList.remove('drag-over'));
    dropZone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropZone.classList.remove('drag-over');
      for (const f of e.dataTransfer.files) this.ingestFile(f);
      const text = e.dataTransfer.getData('text/plain');
      if (text && !e.dataTransfer.files.length) this.setIntentText((intent.value ? `${intent.value}\n` : '') + text);
    });

    if (toggle) {
      toggle.addEventListener('click', () => panel.classList.toggle('collapsed'));
      document.addEventListener('keydown', (e) => {
        if (e.key === '`' && document.activeElement !== intent) panel.classList.toggle('collapsed');
        if (e.key === 'Escape' && this.running) this.stop();
      });
    }
  }

  setStatus(text, kind = 'idle') {
    this.els.status.textContent = text;
    this.els.status.dataset.kind = kind;
    if (this.els.loadingText && (this.running || kind === 'info')) this.els.loadingText.textContent = text;
  }

  setProgress(active) {
    this.els.progressStrip.classList.toggle('is-active', !!active);
    this.els.loadingOverlay?.classList.toggle('is-active', !!active);
  }

  renderAttachments() {
    const { attachments } = this.els;
    attachments.innerHTML = '';
    if (!this.attachments.length) {
      attachments.classList.add('hidden');
      return;
    }
    attachments.classList.remove('hidden');
    this.attachments.forEach((att, i) => {
      const chip = document.createElement('span');
      chip.className = 'chip';
      const label = att.type === 'image' ? 'image' : att.type === 'audio' ? 'audio' : att.type === 'spec' ? 'scene-spec' : 'text';
      chip.textContent = `${label} · ${att.name}`;
      const x = document.createElement('button');
      x.className = 'chip-x';
      x.textContent = '×';
      x.addEventListener('click', () => { this.attachments.splice(i, 1); this.renderAttachments(); });
      chip.appendChild(x);
      attachments.appendChild(chip);
    });
  }

  scheduleHint() {
    if (this._hintTimer) clearTimeout(this._hintTimer);
    this._hintTimer = setTimeout(() => {
      const text = this.els.intent.value.trim();
      if (!text) { this.setStatus(STATUS_IDLE); return; }
      this.setStatus(`prompt: ${text.slice(0, 80)}${text.length > 80 ? '…' : ''}`, 'typing');
    }, 200);
  }

  async ingestFile(file) {
    if (!file) return;
    if (file.type.startsWith('image/')) {
      const buf = await file.arrayBuffer();
      this.attachments.push({ type: 'image', name: file.name, mime: file.type, bytes: new Uint8Array(buf) });
      this.renderAttachments();
      this.setStatus(`attached image: ${file.name}`, 'info');
      this.scheduleAutoRun('attachment');
      return;
    }
    if (file.type.startsWith('audio/')) {
      const buf = await file.arrayBuffer();
      this.attachments.push({ type: 'audio', name: file.name, mime: file.type, bytes: new Uint8Array(buf) });
      this.renderAttachments();
      this.setStatus(`attached audio: ${file.name}`, 'info');
      this.scheduleAutoRun('attachment');
      return;
    }
    const text = await file.text();
    if (file.name.endsWith('.json')) {
      try {
        const parsed = JSON.parse(text);
        if (parsed && (parsed.meshes || parsed.ground || parsed.sky || parsed.scatters)) {
          this.attachments.push({ type: 'spec', name: file.name, value: parsed });
          this.renderAttachments();
          this.setStatus(`attached scene-spec: ${file.name}`, 'info');
          this.scheduleAutoRun('attachment');
          return;
        }
      } catch {}
    }
    this.attachments.push({ type: 'text', name: file.name, value: text.slice(0, 4000) });
    this.renderAttachments();
    this.setStatus(`attached text: ${file.name}`, 'info');
    this.scheduleAutoRun('attachment');
  }

  async handlePaste(e) {
    const items = e.clipboardData?.items || [];
    let consumed = false;
    for (const item of items) {
      if (item.kind === 'file') {
        const file = item.getAsFile();
        if (file) { await this.ingestFile(file); consumed = true; }
      }
    }
    if (consumed) e.preventDefault();
  }

  toggleVoice() {
    if (this.recognizing) {
      this.recognition?.stop();
      return;
    }
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      this.setStatus('voice: SpeechRecognition not available in this browser', 'error');
      return;
    }
    if (!this.recognition) {
      this.recognition = new SR();
      this.recognition.continuous = true;
      this.recognition.interimResults = true;
      this.recognition.lang = 'en-US';
      this.recognition.onresult = (ev) => {
        let final = '', interim = '';
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const r = ev.results[i];
          if (r.isFinal) final += r[0].transcript; else interim += r[0].transcript;
        }
        if (final) {
          const cur = this.els.intent.value;
          this.setIntentText(cur ? `${cur.replace(/\s*\[[^\]]*\]\s*$/, '')} ${final.trim()}` : final.trim(), 'voice');
        } else if (interim) {
          const base = this.els.intent.value.replace(/\s*\[\.\.\.[^\]]*\]\s*$/, '');
          this.els.intent.value = base + (base ? ' ' : '') + `[...${interim.trim()}]`;
          this.scheduleHint();
        }
      };
      this.recognition.onstart = () => { this.recognizing = true; this.els.voiceBtn.classList.add('active'); this.setStatus('voice: listening', 'info'); };
      this.recognition.onend = () => {
        this.recognizing = false; this.els.voiceBtn.classList.remove('active');
        this.els.intent.value = this.els.intent.value.replace(/\s*\[\.\.\.[^\]]*\]\s*$/, '');
        this.setStatus(STATUS_IDLE);
      };
      this.recognition.onerror = (ev) => { this.setStatus(`voice: ${ev.error}`, 'error'); };
    }
    this.recognition.start();
  }

  buildIntentPacket() {
    return {
      text: this.els.intent.value.trim(),
      attachments: this.attachments.slice(),
      nowIso: new Date().toISOString(),
      seed: this._seed(),
    };
  }

  _seed() {
    const text = this.els.intent.value;
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = (h * 16777619) >>> 0; }
    return h || 1;
  }

  abortSignal() {
    return { get aborted() { return this.aborted; } };
  }

  async run(opts = {}) {
    if (this.running) {
      if (opts.auto) {
        this.pendingAutoRun = true;
        this.stop();
      }
      return;
    }
    const packet = this.buildIntentPacket();
    const runKey = this.buildRunKey(packet);
    if (opts.auto && runKey === this.lastRunKey) return;
    if (!packet.text && !packet.attachments.length) {
      this.setStatus('nothing to compose. type something or attach a file.', 'error');
      return;
    }

    const inlineSpec = packet.attachments.find((a) => a.type === 'spec');
    if (inlineSpec && !packet.text) {
      const decision = validateSpec(cloneValue(inlineSpec.value));
      if (decision.kind === 'reject') {
        this.setStatus(`rejected spec: ${decision.summary}`, 'error');
        this.renderSpecPreview(inlineSpec.value, decision.receipt);
        return;
      }
      this.applySpec(decision.spec, { alreadyValidated: true, receipt: decision.receipt });
      const note = decision.properties?.length && decision.properties[0].status !== 'pass' ? ` (clamped)` : '';
      this.setStatus(`applied spec from ${inlineSpec.name}${note}`, 'ok');
      return;
    }

    this.running = true;
    this.aborted = false;
    this.lastRunKey = runKey;
    this.els.runBtn.disabled = true;
    this.els.stopBtn.disabled = false;
    this.setProgress(true);

    try {
      const result = await this.runtime.runIntent(packet, {
        onStatus: (msg, kind) => this.setStatus(msg, kind || 'info'),
        onPartialSpec: (spec) => { if (!this.aborted) this.applySpec(spec, { partial: true }); },
        isAborted: () => this.aborted,
      });
      if (this.aborted) {
        this.setStatus('aborted.', 'info');
      } else if (result?.spec) {
        this.applySpec(result.spec, { alreadyValidated: true, receipt: result.receipt });
        this.setStatus(result.summary || 'composed.', 'ok');
      } else if (result?.error) {
        this.setStatus(`error: ${result.error}`, 'error');
      }
    } catch (e) {
      console.error(e);
      this.setStatus(`error: ${e.message}`, 'error');
    } finally {
      this.running = false;
      this.els.runBtn.disabled = false;
      this.els.stopBtn.disabled = true;
      this.setProgress(false);
      if (this.pendingAutoRun) {
        this.pendingAutoRun = false;
        queueMicrotask(() => this.run({ auto: true }));
      }
    }
  }

  stop() {
    if (!this.running) return;
    this.aborted = true;
    this.setStatus('stopping...', 'info');
  }

  applySpec(spec, opts = {}) {
    if (!spec) return;
    let safeSpec = spec;
    if (!opts.alreadyValidated) {
      const decision = validateSpec(cloneValue(spec));
      if (decision.kind === 'reject') {
        this.setStatus(`rejected spec: ${decision.summary}`, 'error');
        this.renderSpecPreview(spec, decision.receipt);
        return;
      }
      safeSpec = decision.spec;
      this.lastReceipt = decision.receipt;
    } else {
      this.lastReceipt = opts.receipt || null;
    }
    this.lastSpec = safeSpec;
    applySceneSpec(this.scene, safeSpec);
    this.renderSpecPreview(safeSpec, this.lastReceipt);
    this.renderTrace(this.lastReceipt);
  }

  renderSpecPreview(spec, receipt) {
    if (!this.els.specPreview) return;
    this.els.specPreview.textContent = JSON.stringify({ sceneSpec: spec, receipt }, null, 2);
  }

  renderTrace(receipt) {
    const el = this.els.trace;
    if (!el) return;
    const plan = receipt?.provenance?.worldPlan;
    if (!plan) {
      el.replaceChildren();
      return;
    }
    const objects = (plan.objects || []).map((obj) => obj.phrase || obj.label || obj.kind).slice(0, 8).join(', ') || 'none';
    const built = (plan.components || []).map((c) => c.componentId?.replace(/^scene\//, '')).filter(Boolean).slice(0, 8).join(', ') || 'world objects';
    const misses = (plan.unresolvedTerms || plan.coverage?.residualTerms || []).slice(0, 8).join(', ') || 'none';
    const stages = plan.stageTrace?.stages || [];
    const stage = stages[stages.length - 1];
    el.replaceChildren(
      traceRow('Understood', `${plan.biome || 'world'} / ${plan.time || 'auto'} / ${objects}`),
      traceRow('Built', built),
      traceRow('Gaps', misses),
      traceRow('Score', `${plan.intentFidelity?.score ?? '?'}${stage?.notes?.length ? ` (${stage.notes.slice(0, 2).join('; ')})` : ''}`),
    );
  }

  setIntentText(text, reason = 'input') {
    this.els.intent.value = text;
    this.els.intent.dispatchEvent(new CustomEvent('input', { bubbles: true, detail: { reason } }));
  }

  handleIntentInput(reason = 'typing') {
    this.scheduleHint();
    this.scheduleAutoRun(reason);
  }

  scheduleAutoRun(reason = 'typing') {
    if (!this.autoRun) return;
    clearTimeout(this._autoRunTimer);
    this._autoRunTimer = setTimeout(() => this.run({ auto: true, reason }), this.autoRunDelayMs);
  }

  buildRunKey(packet) {
    return JSON.stringify({
      text: packet.text,
      attachments: (packet.attachments || []).map((a) => ({
        type: a.type,
        name: a.name,
        size: a.bytes?.byteLength || a.value?.length || 0,
      })),
    });
  }
}

function cloneValue(value) {
  if (typeof structuredClone === 'function') return structuredClone(value);
  return JSON.parse(JSON.stringify(value));
}

function traceRow(label, value) {
  const row = document.createElement('div');
  row.className = 'trace-row';
  const key = document.createElement('div');
  key.className = 'trace-key';
  key.textContent = label;
  const val = document.createElement('div');
  val.className = 'trace-value';
  val.textContent = value;
  row.append(key, val);
  return row;
}
