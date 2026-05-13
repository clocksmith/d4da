function countMultiset(items) {
  const m = new Map();
  for (const it of items) {
    const k = String(it);
    m.set(k, (m.get(k) || 0) + 1);
  }
  return m;
}

function mean(arr) {
  if (!arr.length) return 0;
  let s = 0;
  for (const x of arr) s += x;
  return s / arr.length;
}

function quantile(sorted, q) {
  if (!sorted.length) return 0;
  const x = Math.max(0, Math.min(1, Number(q) || 0));
  const pos = (sorted.length - 1) * x;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  const w = pos - lo;
  return sorted[lo] * (1 - w) + sorted[hi] * w;
}

function mulberry32(seed) {
  let t = seed >>> 0;
  return function next() {
    t += 0x6D2B79F5;
    let x = t;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

function safeDiv(a, b) {
  if (!(b > 0)) return 0;
  return a / b;
}

export function multisetF1(goldItems, predItems) {
  const gold = Array.isArray(goldItems) ? goldItems : [];
  const pred = Array.isArray(predItems) ? predItems : [];

  if (gold.length === 0 && pred.length === 0) {
    return {
      tp: 0,
      goldCount: 0,
      predCount: 0,
      precision: 1,
      recall: 1,
      f1: 1
    };
  }

  const g = countMultiset(gold);
  const p = countMultiset(pred);

  let tp = 0;
  for (const [k, gv] of g.entries()) {
    const pv = p.get(k) || 0;
    tp += Math.min(gv, pv);
  }

  const precision = safeDiv(tp, pred.length);
  const recall = safeDiv(tp, gold.length);
  const f1 = (precision + recall) > 0 ? (2 * precision * recall) / (precision + recall) : 0;

  return {
    tp,
    goldCount: gold.length,
    predCount: pred.length,
    precision,
    recall,
    f1
  };
}

function nodeSig(node) {
  return `${String(node?.componentId || "")}::${String(node?.componentVersion || "")}`;
}

export function compositionNodeF1(goldCG, predCG) {
  const goldNodes = Array.isArray(goldCG?.nodes) ? goldCG.nodes.map(nodeSig) : [];
  const predNodes = Array.isArray(predCG?.nodes) ? predCG.nodes.map(nodeSig) : [];
  return multisetF1(goldNodes, predNodes);
}

function linkSig(link, nodeById) {
  const fromNode = nodeById.get(String(link?.from?.nodeId || ""));
  const toNode = nodeById.get(String(link?.to?.nodeId || ""));
  const fromComp = `${String(fromNode?.componentId || "")}::${String(fromNode?.componentVersion || "")}`;
  const toComp = `${String(toNode?.componentId || "")}::${String(toNode?.componentVersion || "")}`;
  const fromPort = String(link?.from?.portId || "");
  const toPort = String(link?.to?.portId || "");
  return `${fromComp}::${fromPort}->${toComp}::${toPort}`;
}

export function compositionLinkF1(goldCG, predCG) {
  const goldNodeById = new Map((Array.isArray(goldCG?.nodes) ? goldCG.nodes : []).map((n) => [String(n.nodeId), n]));
  const predNodeById = new Map((Array.isArray(predCG?.nodes) ? predCG.nodes : []).map((n) => [String(n.nodeId), n]));

  const goldLinks = Array.isArray(goldCG?.links)
    ? goldCG.links.map((l) => linkSig(l, goldNodeById))
    : [];
  const predLinks = Array.isArray(predCG?.links)
    ? predCG.links.map((l) => linkSig(l, predNodeById))
    : [];

  return multisetF1(goldLinks, predLinks);
}

function effectSignature(effect) {
  const t = String(effect?.type || "");
  const a = effect?.args && typeof effect.args === "object" ? effect.args : {};

  if (t === "Net.Fetch") {
    return `Net.Fetch|${String(a.origin || "")}|${String(a.url || "")}|${String(a.method || "")}`;
  }
  if (t === "Store.Read") {
    return `Store.Read|${String(a.namespace || "")}|${String(a.key || "")}`;
  }
  if (t === "Store.Write") {
    return `Store.Write|${String(a.namespace || "")}|${String(a.key || "")}`;
  }
  if (t === "Notify") {
    return "Notify";
  }
  if (t === "UI.Patch") {
    return "UI.Patch";
  }
  if (t === "Compute.Run") {
    return `Compute.Run|${String(a.opId || "")}`;
  }
  if (t === "Share.Handoff") {
    return `Share.Handoff|${String(a.target || "")}|${String(a.contentId || "")}`;
  }
  if (t === "Pack.Build") {
    return [
      "Pack.Build",
      String(a?.outputs?.manifest?.namespace || ""),
      String(a?.outputs?.manifest?.key || ""),
      String(a?.outputs?.export?.namespace || ""),
      String(a?.outputs?.export?.key || "")
    ].join("|");
  }
  if (t === "Pack.Import") {
    return [
      "Pack.Import",
      String(a?.source?.namespace || ""),
      String(a?.outputs?.manifest?.namespace || ""),
      String(a?.outputs?.manifest?.key || "")
    ].join("|");
  }
  return t;
}

export function effectGraphF1(goldEG, predEG) {
  const goldEffects = Array.isArray(goldEG?.effects) ? goldEG.effects : [];
  const predEffects = Array.isArray(predEG?.effects) ? predEG.effects : [];

  const goldSigById = new Map(goldEffects.map((e) => [String(e.effectId), effectSignature(e)]));
  const predSigById = new Map(predEffects.map((e) => [String(e.effectId), effectSignature(e)]));

  const goldEffectSigs = goldEffects.map((e) => `E:${effectSignature(e)}`);
  const predEffectSigs = predEffects.map((e) => `E:${effectSignature(e)}`);

  const goldEdges = Array.isArray(goldEG?.edges) ? goldEG.edges : [];
  const predEdges = Array.isArray(predEG?.edges) ? predEG.edges : [];

  const goldEdgeSigs = goldEdges.map((ed) => {
    const fs = goldSigById.get(String(ed?.from || "")) || "";
    const ts = goldSigById.get(String(ed?.to || "")) || "";
    return `D:${fs}->${ts}`;
  });

  const predEdgeSigs = predEdges.map((ed) => {
    const fs = predSigById.get(String(ed?.from || "")) || "";
    const ts = predSigById.get(String(ed?.to || "")) || "";
    return `D:${fs}->${ts}`;
  });

  const effect = multisetF1(goldEffectSigs, predEffectSigs);
  const edge = multisetF1(goldEdgeSigs, predEdgeSigs);
  const overall = multisetF1([...goldEffectSigs, ...goldEdgeSigs], [...predEffectSigs, ...predEdgeSigs]);

  return {
    effect,
    edge,
    overall,
    f1: overall.f1
  };
}

export function bootstrapPairedMeanDeltaCI({
  baselineValues,
  challengerValues,
  samples = 2000,
  seed = 42,
  alpha = 0.05
} = {}) {
  const a = Array.isArray(baselineValues) ? baselineValues : [];
  const b = Array.isArray(challengerValues) ? challengerValues : [];
  if (a.length !== b.length) {
    throw new Error("bootstrapPairedMeanDeltaCI: baseline/challenger length mismatch");
  }

  const deltas = [];
  for (let i = 0; i < a.length; i++) {
    const x = Number(a[i]);
    const y = Number(b[i]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    deltas.push(y - x);
  }

  if (!deltas.length) {
    return {
      n: 0,
      meanDelta: 0,
      ciLower: 0,
      ciUpper: 0
    };
  }

  const rng = mulberry32((Number(seed) || 42) >>> 0);
  const n = deltas.length;
  const k = Math.max(200, Math.min(20000, Math.floor(Number(samples) || 2000)));

  const boot = new Array(k);
  for (let s = 0; s < k; s++) {
    let acc = 0;
    for (let i = 0; i < n; i++) {
      const idx = Math.floor(rng() * n);
      acc += deltas[idx];
    }
    boot[s] = acc / n;
  }
  boot.sort((x, y) => x - y);

  const lowerQ = alpha / 2;
  const upperQ = 1 - (alpha / 2);
  return {
    n,
    meanDelta: mean(deltas),
    ciLower: quantile(boot, lowerQ),
    ciUpper: quantile(boot, upperQ)
  };
}
