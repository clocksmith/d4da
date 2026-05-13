export class DynamicResolutionScaler {
  constructor({ targetMs = 16.7, hysteresis = 1.5, minScale = 0.5, maxScale = 1.0, stepUp = 0.05, stepDown = 0.1 } = {}) {
    this.targetMs = targetMs;
    this.hysteresis = hysteresis;
    this.minScale = minScale;
    this.maxScale = maxScale;
    this.stepUp = stepUp;
    this.stepDown = stepDown;
    this.scale = 1.0;
    this.smoothMs = targetMs;
    this.alpha = 0.1;
  }

  update(frameMs) {
    if (!Number.isFinite(frameMs) || frameMs <= 0) return this.scale;
    this.smoothMs = this.smoothMs + (frameMs - this.smoothMs) * this.alpha;
    if (this.smoothMs > this.targetMs + this.hysteresis) {
      this.scale = Math.max(this.minScale, this.scale - this.stepDown);
    } else if (this.smoothMs < this.targetMs - this.hysteresis) {
      this.scale = Math.min(this.maxScale, this.scale + this.stepUp);
    }
    return this.scale;
  }

  resolution(width, height) {
    return [
      Math.max(1, Math.floor(width * this.scale)),
      Math.max(1, Math.floor(height * this.scale)),
    ];
  }
}
