function dot(weights, x) {
  let s = 0;
  for (let i = 0; i < weights.length; i++) s += weights[i] * x[i];
  return s;
}

export function sigmoid(v) {
  if (v >= 30) return 1;
  if (v <= -30) return 0;
  return 1 / (1 + Math.exp(-v));
}

export function softmax(logits) {
  if (!Array.isArray(logits) || !logits.length) return [];
  let max = Number.NEGATIVE_INFINITY;
  for (const x of logits) {
    const n = Number(x);
    if (Number.isFinite(n) && n > max) max = n;
  }
  const exps = [];
  let sum = 0;
  for (const x of logits) {
    const e = Math.exp((Number.isFinite(x) ? x : 0) - max);
    exps.push(e);
    sum += e;
  }
  if (!(sum > 0)) return exps.map(() => 1 / exps.length);
  return exps.map((e) => e / sum);
}

export function predictLinear({ weights, bias = 0, features, min = null, max = null } = {}) {
  if (!Array.isArray(weights) || !Array.isArray(features) || weights.length !== features.length) {
    throw new Error("predictLinear: weights/features shape mismatch");
  }
  let out = dot(weights, features) + Number(bias || 0);
  if (Number.isFinite(min)) out = Math.max(min, out);
  if (Number.isFinite(max)) out = Math.min(max, out);
  return out;
}

export function predictCategorical({ weights, bias, classes, features } = {}) {
  if (!Array.isArray(weights) || !weights.length) {
    throw new Error("predictCategorical: weights[][] required");
  }
  if (!Array.isArray(classes) || classes.length !== weights.length) {
    throw new Error("predictCategorical: classes length must match rows");
  }
  if (!Array.isArray(features)) {
    throw new Error("predictCategorical: features[] required");
  }
  const dim = features.length;
  for (const row of weights) {
    if (!Array.isArray(row) || row.length !== dim) {
      throw new Error("predictCategorical: row dimension mismatch");
    }
  }
  const b = Array.isArray(bias) && bias.length === weights.length
    ? bias
    : weights.map(() => 0);
  const logits = weights.map((row, i) => dot(row, features) + Number(b[i] || 0));
  const probs = softmax(logits);

  let best = 0;
  for (let i = 1; i < probs.length; i++) {
    if (probs[i] > probs[best]) best = i;
  }
  return {
    label: String(classes[best]),
    index: best,
    probability: probs[best],
    probabilities: probs
  };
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

function shuffledIndices(n, rand) {
  const arr = Array.from({ length: n }, (_, i) => i);
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const t = arr[i];
    arr[i] = arr[j];
    arr[j] = t;
  }
  return arr;
}

export function trainLinearRegression({
  xs,
  ys,
  epochs = 60,
  learningRate = 0.05,
  l2 = 1e-4,
  seed = 42
} = {}) {
  if (!Array.isArray(xs) || !xs.length) throw new Error("trainLinearRegression: xs[] required");
  if (!Array.isArray(ys) || ys.length !== xs.length) throw new Error("trainLinearRegression: ys[] length mismatch");
  const dim = Array.isArray(xs[0]) ? xs[0].length : 0;
  if (!dim) throw new Error("trainLinearRegression: empty feature vector");

  const w = new Float64Array(dim);
  let b = 0;
  const rand = mulberry32((Number(seed) || 42) >>> 0);
  const maxEpochs = Math.max(1, Math.min(5000, Math.floor(Number(epochs) || 60)));
  const lr0 = Math.max(1e-6, Number(learningRate) || 0.05);
  const l2w = Math.max(0, Number(l2) || 0);
  const history = [];

  for (let epoch = 0; epoch < maxEpochs; epoch++) {
    const order = shuffledIndices(xs.length, rand);
    const lr = lr0 / Math.sqrt(1 + epoch * 0.03);
    let mse = 0;
    for (const idx of order) {
      const x = xs[idx];
      const y = Number(ys[idx] || 0);
      const pred = dot(w, x) + b;
      const err = pred - y;
      mse += err * err;
      for (let j = 0; j < dim; j++) {
        const grad = err * x[j] + l2w * w[j];
        w[j] -= lr * grad;
      }
      b -= lr * err;
    }
    history.push({
      epoch: epoch + 1,
      mse: mse / xs.length
    });
  }

  return {
    weights: Array.from(w, (v) => Number(v.toFixed(9))),
    bias: Number(b.toFixed(9)),
    history
  };
}

export function trainSoftmaxClassifier({
  xs,
  ys,
  classCount,
  epochs = 80,
  learningRate = 0.05,
  l2 = 1e-4,
  seed = 42
} = {}) {
  if (!Array.isArray(xs) || !xs.length) throw new Error("trainSoftmaxClassifier: xs[] required");
  if (!Array.isArray(ys) || ys.length !== xs.length) throw new Error("trainSoftmaxClassifier: ys[] length mismatch");
  const classes = Math.max(2, Math.floor(Number(classCount) || 0));
  const dim = Array.isArray(xs[0]) ? xs[0].length : 0;
  if (!dim) throw new Error("trainSoftmaxClassifier: empty feature vector");

  const w = Array.from({ length: classes }, () => new Float64Array(dim));
  const b = new Float64Array(classes);
  const rand = mulberry32((Number(seed) || 42) >>> 0);
  const maxEpochs = Math.max(1, Math.min(5000, Math.floor(Number(epochs) || 80)));
  const lr0 = Math.max(1e-6, Number(learningRate) || 0.05);
  const l2w = Math.max(0, Number(l2) || 0);
  const history = [];

  for (let epoch = 0; epoch < maxEpochs; epoch++) {
    const order = shuffledIndices(xs.length, rand);
    const lr = lr0 / Math.sqrt(1 + epoch * 0.03);
    let correct = 0;
    let loss = 0;

    for (const idx of order) {
      const x = xs[idx];
      const y = Math.max(0, Math.min(classes - 1, Math.floor(Number(ys[idx]) || 0)));

      const logits = w.map((row, c) => dot(row, x) + b[c]);
      const probs = softmax(logits);
      const pY = Math.max(1e-12, Number(probs[y] || 0));
      loss += -Math.log(pY);
      const pred = probs.indexOf(Math.max(...probs));
      if (pred === y) correct++;

      for (let c = 0; c < classes; c++) {
        const target = c === y ? 1 : 0;
        const diff = probs[c] - target;
        for (let j = 0; j < dim; j++) {
          const grad = diff * x[j] + l2w * w[c][j];
          w[c][j] -= lr * grad;
        }
        b[c] -= lr * diff;
      }
    }
    history.push({
      epoch: epoch + 1,
      loss: loss / xs.length,
      accuracy: correct / xs.length
    });
  }

  return {
    weights: w.map((row) => Array.from(row, (v) => Number(v.toFixed(9)))),
    bias: Array.from(b, (v) => Number(v.toFixed(9))),
    history
  };
}

export function trainBinaryLogistic({
  xs,
  ys,
  epochs = 100,
  learningRate = 0.05,
  l2 = 1e-4,
  seed = 42
} = {}) {
  if (!Array.isArray(xs) || !xs.length) throw new Error("trainBinaryLogistic: xs[] required");
  if (!Array.isArray(ys) || ys.length !== xs.length) throw new Error("trainBinaryLogistic: ys[] length mismatch");
  const dim = Array.isArray(xs[0]) ? xs[0].length : 0;
  if (!dim) throw new Error("trainBinaryLogistic: empty feature vector");

  const w = new Float64Array(dim);
  let b = 0;
  const rand = mulberry32((Number(seed) || 42) >>> 0);
  const maxEpochs = Math.max(1, Math.min(5000, Math.floor(Number(epochs) || 100)));
  const lr0 = Math.max(1e-6, Number(learningRate) || 0.05);
  const l2w = Math.max(0, Number(l2) || 0);
  const history = [];

  for (let epoch = 0; epoch < maxEpochs; epoch++) {
    const order = shuffledIndices(xs.length, rand);
    const lr = lr0 / Math.sqrt(1 + epoch * 0.03);
    let correct = 0;
    let loss = 0;

    for (const idx of order) {
      const x = xs[idx];
      const y = (Number(ys[idx]) || 0) > 0 ? 1 : 0;
      const z = dot(w, x) + b;
      const p = sigmoid(z);
      const err = p - y;
      const pSafe = Math.max(1e-12, Math.min(1 - 1e-12, p));
      loss += -(y * Math.log(pSafe) + (1 - y) * Math.log(1 - pSafe));
      if ((p >= 0.5 ? 1 : 0) === y) correct++;

      for (let j = 0; j < dim; j++) {
        const grad = err * x[j] + l2w * w[j];
        w[j] -= lr * grad;
      }
      b -= lr * err;
    }
    history.push({
      epoch: epoch + 1,
      loss: loss / xs.length,
      accuracy: correct / xs.length
    });
  }

  return {
    weights: Array.from(w, (v) => Number(v.toFixed(9))),
    bias: Number(b.toFixed(9)),
    history
  };
}
