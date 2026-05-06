// Page wiring for /c/forge — Gemma 4 31B selected-logit splice console.

import { loadNpy, sha256Hex } from './npy.js';
import { probeBackend, backendInfo, chunkDot, softcapTanh } from './webgpu-lane.js';

const DATA_ROOT = 'data/gemma';

const $ = (id) => document.getElementById(id);

function fmt(n, digits = 6) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '—';
  return n.toFixed(digits);
}
function fmtSigned(n, digits = 6) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '—';
  const sign = n >= 0 ? '+' : '−';
  return `${sign}${Math.abs(n).toFixed(digits)}`;
}
function shortHash(h, len = 12) {
  if (!h) return '—';
  return h.length > len ? `${h.slice(0, len)}…` : h;
}

async function fetchJson(path) {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`fetch ${path}: ${res.status}`);
  return res.json();
}

async function fetchText(path) {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`fetch ${path}: ${res.status}`);
  return res.text();
}

async function main() {
  const [meta, receipt, frozen] = await Promise.all([
    fetchJson(`${DATA_ROOT}/forge-meta.json`),
    fetchJson(`${DATA_ROOT}/splice-receipt.json`),
    fetchJson(`${DATA_ROOT}/frozen-reference.summary.json`),
  ]);

  // Header --------------------------------------------------
  $('meta-doe-commit').textContent = `doe@${meta.pinnedDoeCommit.slice(0, 9)}`;
  $('footer-commit').textContent = meta.pinnedDoeCommit.slice(0, 9);

  // Locate the selected-token candidate run in the schema-bound receipt.
  const selectedTokenId = receipt.splicePoint.selectedTokenId;
  const sel = receipt.cslRun.candidateRuns.find((c) => c.tokenId === selectedTokenId);
  if (!sel) throw new Error(`selected token ${selectedTokenId} not found in candidateRuns`);

  // Prompt --------------------------------------------------
  const promptText = frozen.promptText || '<bos>The color of the sky is';
  $('prompt-text').textContent = promptText;
  $('prompt-tokens').textContent = `→ token ${selectedTokenId} ·${receipt.splicePoint.selectedText}`;

  // Lane 1 — Reference --------------------------------------
  $('ref-fixture-path').textContent = frozen._provenance.extractedFrom;
  $('ref-frozen-at').textContent = frozen.frozenAt || '—';
  $('ref-token').textContent = `${selectedTokenId} ·${receipt.splicePoint.selectedText}`;
  $('ref-logit').textContent = fmt(receipt.dopplerReference.expectedSelectedLogit, 6);
  const top2 = receipt.dopplerReference.expectedTopKLogits[1];
  $('ref-top2-logit').textContent = top2 ? `${fmt(top2.logit, 6)} · token ${top2.tokenId}` : '—';
  $('ref-top1-margin').textContent = top2
    ? fmt(receipt.dopplerReference.expectedSelectedLogit - top2.logit, 6)
    : '—';
  $('ref-tensor-shape').textContent = `${frozen.spliceInput.shape.join('×')} · ${frozen.spliceInput.dtype} · ${frozen.spliceInput.byteLength} B`;
  $('ref-tensor-sha').textContent = shortHash(frozen.spliceInput.sha256, 16);
  $('ref-status').textContent = 'loaded';

  // Lane 4 — Receipt (render before live work so it's visible) --
  const cslRun = receipt.cslRun;
  $('rec-verdict').textContent = receipt.verdict || '—';
  $('rec-argmax-stable').textContent = cslRun.argmaxDecisionStable ? 'true' : 'false';
  if (cslRun.argmaxDecisionStable) $('rec-argmax-stable').classList.add('ok');
  $('rec-csl-argmax').textContent = `${cslRun.cslArgmaxTokenId} ·${receipt.splicePoint.selectedText}`;
  $('rec-ref-argmax').textContent = `${cslRun.referenceArgmaxTokenId} ·${receipt.splicePoint.selectedText}`;
  $('rec-max-diff').textContent = fmt(cslRun.maxLogitAbsDiff, 6);
  $('rec-strict').textContent = cslRun.strictLogitTolerancePassed
    ? `passed (atol=${cslRun.strictLogitToleranceAtol})`
    : `recorded (atol=${cslRun.strictLogitToleranceAtol})`;
  $('rec-strict').classList.add(cslRun.strictLogitTolerancePassed ? 'ok' : 'warn');
  $('rec-margin').textContent = fmt(cslRun.decisionMarginLowerBound, 6);
  $('rec-scope').textContent = receipt.claim.scope;
  $('rec-notwhat').textContent = receipt.claim.notWhat;
  $('receipt-pill').textContent = receipt.verdict
    ? receipt.verdict.toUpperCase()
    : 'BOUND';
  $('receipt-status').textContent = 'rendered';

  // Backend probe before chunks render so the pill is right.
  await probeBackend();
  const backend = backendInfo();
  if (backend.kind === 'webgpu') {
    $('tail-pill').textContent = 'LIVE · WEBGPU';
    $('tail-pill').classList.remove('computing');
    $('tail-pill').classList.add('live-webgpu');
  } else {
    $('tail-pill').textContent = 'LIVE · CPU FALLBACK';
    $('tail-pill').classList.remove('computing');
    $('tail-pill').classList.add('live-cpu');
  }
  $('tail-backend').textContent = backend.label;

  // Lane 1 handoff hash (live) — fetch post_ffn.npy and verify its sha256
  // against the receipt's recorded hash. Runs in parallel with chunk
  // verification below.
  const handoffVerifyPromise = (async () => {
    try {
      const res = await fetch(`${DATA_ROOT}/handoff/post_ffn.npy`);
      if (!res.ok) throw new Error(`handoff fetch ${res.status}`);
      const bytes = new Uint8Array(await res.arrayBuffer());
      const hash = await sha256Hex(bytes);
      const ok = hash === frozen.spliceInput.sha256;
      $('ref-tensor-sha-live').textContent = shortHash(hash, 16);
      $('ref-tensor-verify').textContent = ok ? 'sha256 ✓ matches receipt' : 'sha256 ✗ mismatch';
      $('ref-tensor-verify').classList.add(ok ? 'ok' : 'fail');
      $('ref-status').textContent = ok ? 'verified' : 'mismatch';
      return ok;
    } catch (err) {
      $('ref-tensor-sha-live').textContent = '(failed)';
      $('ref-tensor-verify').textContent = `error: ${err.message}`;
      $('ref-tensor-verify').classList.add('fail');
      return false;
    }
  })();

  // Lane 2 + 3 — chunks ------------------------------------
  const handoffEl = $('handoff-chunks');
  const tailEl = $('tail-chunks');
  const recordedChunks = sel.chunkResults;

  for (const ch of recordedChunks) {
    const row = document.createElement('div');
    row.className = 'chunk-row pending';
    row.id = `handoff-row-${ch.chunkIndex}`;
    row.innerHTML = `
      <span class="label">chunk ${ch.chunkIndex}</span>
      <span class="recorded-val">act ${shortHash(ch.activation.sha256, 10)}</span>
      <span class="recorded-val">w ${shortHash(ch.weight.sha256, 10)}</span>
      <span class="recorded-val">out ${shortHash(ch.outputSha256, 10)}</span>
      <span class="diff" data-status>—</span>
    `;
    handoffEl.appendChild(row);

    const trow = document.createElement('div');
    trow.className = 'chunk-row pending';
    trow.id = `tail-row-${ch.chunkIndex}`;
    trow.innerHTML = `
      <span class="label">chunk ${ch.chunkIndex}</span>
      <span class="recorded-val">recorded ${fmt(ch.outputValue, 6)}</span>
      <span class="live-val" data-live>live —</span>
      <span class="recorded-val">cpu-ref ${fmt(ch.cpuPartial, 6)}</span>
      <span class="diff" data-diff>—</span>
    `;
    tailEl.appendChild(trow);
  }

  // Recorded aggregate values for the bottom panel.
  $('tail-raw-recorded').textContent = `recorded ${fmt(sel.rawLogit, 6)}`;
  $('tail-softcap-recorded').textContent = `recorded ${fmt(sel.softcappedLogit, 6)}`;
  $('tail-doppler-recorded').textContent = `Doppler ${fmt(sel.expectedLogit, 6)}`;

  // CSL source panes.
  await loadCslPanes();

  // Compute lane 2 and lane 3 live.
  let liveSum = 0;
  let allHandoffMatch = true;
  let anyTailMismatch = false;
  for (const ch of recordedChunks) {
    const handoffRow = $(`handoff-row-${ch.chunkIndex}`);
    const tailRow = $(`tail-row-${ch.chunkIndex}`);
    handoffRow.classList.remove('pending');
    tailRow.classList.remove('pending');

    const chunkPath = `${DATA_ROOT}/chunks/chunk-${String(ch.chunkIndex).padStart(4, '0')}`;
    const [act, w, out] = await Promise.all([
      loadNpy(`${chunkPath}/activation.npy`),
      loadNpy(`${chunkPath}/weight.npy`),
      loadNpy(`${chunkPath}/output.npy`),
    ]);

    // Hash verification (handoff lane). The receipt records sha256 over
    // each .npy file in full (header + data), not just the data segment,
    // so hash `raw` here.
    const [actHash, wHash, outHash] = await Promise.all([
      sha256Hex(act.raw),
      sha256Hex(w.raw),
      sha256Hex(out.raw),
    ]);
    const okAct = actHash === ch.activation.sha256;
    const okW = wHash === ch.weight.sha256;
    const okOut = outHash === ch.outputSha256;
    const allOk = okAct && okW && okOut;
    handoffRow.classList.add(allOk ? 'match' : 'mismatch');
    if (!allOk) allHandoffMatch = false;
    handoffRow.querySelector('[data-status]').textContent = allOk ? 'sha256 ✓' : 'sha256 ✗';

    // Live compute (tail lane).
    const { value } = await chunkDot({
      activationView: act.view,
      weightView: w.view,
      count: ch.hiddenCount,
    });
    liveSum += value;
    const recordedF32 = out.view[0];
    const diff = value - recordedF32;
    const diffAbs = Math.abs(diff);
    const tight = diffAbs < 1e-3;
    tailRow.classList.add(tight ? 'match' : 'mismatch');
    if (!tight) anyTailMismatch = true;
    tailRow.querySelector('[data-live]').textContent = `live ${fmt(value, 6)}`;
    tailRow.querySelector('[data-diff]').textContent = `Δ ${fmtSigned(diff, 6)}`;
  }

  // Aggregate live result.
  $('tail-raw-live').textContent = `live ${fmt(liveSum, 6)}`;
  const liveSoftcap = softcapTanh(liveSum, cslRun.softcap);
  $('tail-softcap-live').textContent = `live ${fmt(liveSoftcap, 6)}`;
  const dopplerDelta = liveSoftcap - sel.expectedLogit;
  $('tail-doppler-live').textContent = `live ${fmt(liveSoftcap, 6)}`;
  $('tail-raw-diff').textContent = `Δ ${fmtSigned(liveSum - sel.rawLogit, 6)}`;
  $('tail-softcap-diff').textContent = `Δ ${fmtSigned(liveSoftcap - sel.softcappedLogit, 6)}`;
  $('tail-doppler-diff').textContent = `Δ ${fmtSigned(dopplerDelta, 6)}`;
  if (Math.abs(liveSum - sel.rawLogit) < 1e-2) document.querySelectorAll('.agg-row')[0].classList.add('bound');
  if (Math.abs(liveSoftcap - sel.softcappedLogit) < 1e-2) document.querySelectorAll('.agg-row')[1].classList.add('bound');
  if (Math.abs(dopplerDelta) < cslRun.strictLogitToleranceAtol * 5) document.querySelectorAll('.agg-row')[2].classList.add('bound');

  // Lane 2 status line.
  $('handoff-verify-status').textContent = allHandoffMatch
    ? `all ${recordedChunks.length} chunks sha256-bound to receipt`
    : `mismatch detected — see chunk rows`;
  $('handoff-verify-status').classList.add(allHandoffMatch ? 'ok' : 'fail');
  $('handoff-status').textContent = allHandoffMatch ? 'verified' : 'mismatch';

  // Lane 3 status line.
  $('tail-status').textContent = anyTailMismatch
    ? 'live ≠ recorded'
    : `live = recorded · backend ${backend.kind}`;

  // Surface handoff verification once it lands (it usually completes
  // before the chunk loop, but await it explicitly so any error gets
  // surfaced even on slow connections).
  await handoffVerifyPromise;
}

async function loadCslPanes() {
  const targets = [
    'final_norm_f16_pe_program',
    'final_norm_f16_layout',
    'lm_head_prefill_pe_program',
    'lm_head_prefill_layout',
  ];
  await Promise.all(
    targets.map(async (name) => {
      const text = await fetchText(`${DATA_ROOT}/csl/${name}.csl`);
      const pane = $(`csl-${name}`);
      if (pane) pane.textContent = text;
    }),
  );

  const tabs = document.querySelectorAll('.csl-tab');
  tabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      const which = tab.dataset.csl;
      tabs.forEach((t) => t.classList.toggle('active', t === tab));
      document.querySelectorAll('.csl-pane').forEach((p) => {
        p.classList.toggle('active', p.id === `csl-${which}`);
      });
    });
  });
}

main().catch((err) => {
  console.error(err);
  document.body.insertAdjacentHTML(
    'afterbegin',
    `<pre style="background:#fff5f5;color:#c73e3e;padding:1rem;margin:1rem;border:1px solid #c73e3e;border-radius:6px;font-family:'JetBrains Mono',monospace;">forge load failed: ${err.message}</pre>`,
  );
});
