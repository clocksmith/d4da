export class MorphTargetSet {
  constructor({ baseVertices, targets = [] } = {}) {
    this.baseVertices = baseVertices;
    this.targets = targets;
    this.weights = new Float32Array(targets.length);
  }

  setWeight(index, weight) {
    if (index >= 0 && index < this.weights.length) this.weights[index] = weight;
  }

  apply(out = null) {
    const result = out || new Float32Array(this.baseVertices.length);
    result.set(this.baseVertices);
    for (let t = 0; t < this.targets.length; t++) {
      const w = this.weights[t];
      if (w === 0) continue;
      const delta = this.targets[t];
      for (let i = 0; i < delta.length; i++) result[i] += delta[i] * w;
    }
    return result;
  }
}
