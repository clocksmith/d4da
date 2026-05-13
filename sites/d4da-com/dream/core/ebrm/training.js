import { sha256HexString } from "../util/hash.js";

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

function shuffleInPlace(arr, rand) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const t = arr[i];
    arr[i] = arr[j];
    arr[j] = t;
  }
}

function dot(weights, x) {
  let s = 0;
  for (let i = 0; i < weights.length; i++) s += weights[i] * x[i];
  return s;
}

function logistic(x) {
  if (x >= 30) return 1;
  if (x <= -30) return 0;
  return 1 / (1 + Math.exp(-x));
}

function log1pExp(x) {
  if (x > 30) return x;
  if (x < -30) return Math.exp(x);
  return Math.log1p(Math.exp(x));
}

function assertPairs(pairs) {
  if (!Array.isArray(pairs) || pairs.length === 0) {
    throw new Error("trainPairwiseLinearEbrm: pairs[] required");
  }
  const dim = Array.isArray(pairs[0]?.xPos) ? pairs[0].xPos.length : 0;
  if (!dim) throw new Error("trainPairwiseLinearEbrm: pair.xPos[] required");
  for (const p of pairs) {
    if (!Array.isArray(p?.xPos) || !Array.isArray(p?.xNeg)) {
      throw new Error("trainPairwiseLinearEbrm: each pair requires xPos[] and xNeg[]");
    }
    if (p.xPos.length !== dim || p.xNeg.length !== dim) {
      throw new Error("trainPairwiseLinearEbrm: feature dimension mismatch across pairs");
    }
    for (const v of p.xPos) if (!Number.isFinite(v)) throw new Error("trainPairwiseLinearEbrm: non-finite xPos feature");
    for (const v of p.xNeg) if (!Number.isFinite(v)) throw new Error("trainPairwiseLinearEbrm: non-finite xNeg feature");
  }
  return dim;
}

export function splitPairsByIntent(pairs, { trainRatio = 0.8 } = {}) {
  if (!Array.isArray(pairs) || !pairs.length) return { trainPairs: [], valPairs: [] };

  const ratio = Math.max(0.5, Math.min(0.95, Number(trainRatio) || 0.8));
  const trainPairs = [];
  const valPairs = [];

  for (const p of pairs) {
    const key = `${String(p.datasetId || "")}:${String(p.intentId || "")}`;
    const h = sha256HexString(key);
    const n = Number.parseInt(h.slice(0, 8), 16) / 0xffffffff;
    if (n < ratio) trainPairs.push(p);
    else valPairs.push(p);
  }

  // Avoid empty validation splits on tiny runs.
  if (!valPairs.length && trainPairs.length > 1) {
    valPairs.push(trainPairs.pop());
  }

  return { trainPairs, valPairs };
}

export function evaluatePairwiseLinearEbrm({ weights, pairs, margin = 1.0 } = {}) {
  if (!Array.isArray(pairs) || !pairs.length) {
    return {
      pairCount: 0,
      pairAccuracy: 0,
      meanLoss: 0,
      meanMargin: 0
    };
  }

  let ok = 0;
  let loss = 0;
  let marginSum = 0;

  for (const p of pairs) {
    const ePos = dot(weights, p.xPos);
    const eNeg = dot(weights, p.xNeg);
    const m = eNeg - ePos;
    const z = (Number(margin) || 1.0) + ePos - eNeg;

    if (m > 0) ok++;
    marginSum += m;
    loss += log1pExp(z);
  }

  return {
    pairCount: pairs.length,
    pairAccuracy: ok / pairs.length,
    meanLoss: loss / pairs.length,
    meanMargin: marginSum / pairs.length
  };
}

export function trainPairwiseLinearEbrm({
  pairs,
  featureIds,
  epochs = 40,
  learningRate = 0.05,
  l2 = 1e-3,
  margin = 1.0,
  seed = 42,
  logEvery = 5
} = {}) {
  const dim = assertPairs(pairs);
  if (!Array.isArray(featureIds) || featureIds.length !== dim) {
    throw new Error("trainPairwiseLinearEbrm: featureIds length must match feature dimension");
  }

  const maxEpochs = Math.max(1, Math.min(2000, Math.floor(Number(epochs) || 40)));
  const lr0 = Math.max(1e-6, Number(learningRate) || 0.05);
  const l2w = Math.max(0, Number(l2) || 0);
  const m = Number.isFinite(margin) ? margin : 1.0;

  const rand = mulberry32((Number(seed) || 42) >>> 0);
  const weights = new Float64Array(dim);
  const order = Array.from({ length: pairs.length }, (_, i) => i);
  const history = [];

  for (let epoch = 0; epoch < maxEpochs; epoch++) {
    shuffleInPlace(order, rand);
    const lr = lr0 / Math.sqrt(1 + epoch * 0.05);

    let epochLoss = 0;
    let epochOk = 0;

    for (const idx of order) {
      const p = pairs[idx];
      const ePos = dot(weights, p.xPos);
      const eNeg = dot(weights, p.xNeg);
      const gap = eNeg - ePos;
      const z = m + ePos - eNeg;
      const s = logistic(z);

      if (gap > 0) epochOk++;
      epochLoss += log1pExp(z);

      for (let j = 0; j < dim; j++) {
        const grad = s * (p.xPos[j] - p.xNeg[j]) + l2w * weights[j];
        weights[j] -= lr * grad;
      }
    }

    const rec = {
      epoch: epoch + 1,
      learningRate: lr,
      meanLoss: epochLoss / pairs.length,
      pairAccuracy: epochOk / pairs.length
    };
    if ((epoch + 1) % Math.max(1, Math.floor(logEvery)) === 0 || epoch === 0 || epoch === maxEpochs - 1) {
      history.push(rec);
    }
  }

  const finalEval = evaluatePairwiseLinearEbrm({ weights, pairs, margin: m });

  return {
    featureIds: Array.from(featureIds),
    weights: Array.from(weights, (v) => Number(v.toFixed(9))),
    trainMetrics: finalEval,
    history
  };
}

export function rankFeatureWeights({ featureIds, weights, topK = 12 } = {}) {
  if (!Array.isArray(featureIds) || !Array.isArray(weights) || featureIds.length !== weights.length) {
    return [];
  }
  const rows = featureIds.map((id, i) => ({ featureId: id, weight: Number(weights[i]) || 0 }));
  rows.sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight) || a.featureId.localeCompare(b.featureId));
  return rows.slice(0, Math.max(1, Math.min(rows.length, Math.floor(topK) || 12)));
}
