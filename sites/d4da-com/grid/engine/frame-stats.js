export class FrameStats {
  constructor({ window = 120 } = {}) {
    this.window = window;
    this.frames = new Float32Array(window);
    this.idx = 0;
    this.count = 0;
    this.lastTimestamp = null;
    this.frameMs = 0;
    this.fps = 0;
    this.drawCalls = 0;
    this.triangles = 0;
    this.instances = 0;
  }

  beginFrame(now) {
    if (this.lastTimestamp != null) {
      const dt = now - this.lastTimestamp;
      this.frames[this.idx] = dt;
      this.idx = (this.idx + 1) % this.window;
      this.count = Math.min(this.count + 1, this.window);
      this.frameMs = dt;
      this.fps = dt > 0 ? 1000 / dt : 0;
    }
    this.lastTimestamp = now;
    this.drawCalls = 0;
    this.triangles = 0;
    this.instances = 0;
  }

  recordDraw(triCount, instanceCount = 1) {
    this.drawCalls++;
    this.triangles += triCount * Math.max(1, instanceCount);
    this.instances += instanceCount;
  }

  averageFps() {
    if (!this.count) return 0;
    let sum = 0;
    for (let i = 0; i < this.count; i++) sum += this.frames[i];
    return this.count * 1000 / sum;
  }

  percentile(p = 0.99) {
    if (!this.count) return 0;
    const arr = Array.from(this.frames.slice(0, this.count));
    arr.sort((a, b) => a - b);
    return arr[Math.floor((arr.length - 1) * p)];
  }
}
