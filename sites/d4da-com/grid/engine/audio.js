export class AudioEngine {
  constructor() {
    this.context = null;
    this.listenerNode = null;
    this.master = null;
    this.ambientGain = null;
    this.reverbGain = null;
    this.dryGain = null;
    this.convolver = null;
    this.activeLoops = new Map();
    this.activeOneshots = new Set();
    this.zone = null;
  }

  async ensure() {
    if (this.context) return this.context;
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.context = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 1.0;
    this.master.connect(ctx.destination);
    this.dryGain = ctx.createGain();
    this.dryGain.connect(this.master);
    this.reverbGain = ctx.createGain();
    this.reverbGain.gain.value = 0.0;
    this.convolver = ctx.createConvolver();
    this.convolver.buffer = makeImpulseResponse(ctx, { duration: 1.4, decay: 2 });
    this.convolver.connect(this.reverbGain);
    this.reverbGain.connect(this.master);
    this.ambientGain = ctx.createGain();
    this.ambientGain.gain.value = 0.6;
    this.ambientGain.connect(this.dryGain);
    this.ambientGain.connect(this.convolver);
    this.listenerNode = ctx.listener;
    return ctx;
  }

  setListener(camera) {
    if (!this.context || !this.listenerNode) return;
    const p = camera.position;
    const f = camera.forward();
    if ('positionX' in this.listenerNode) {
      this.listenerNode.positionX.value = p[0];
      this.listenerNode.positionY.value = p[1];
      this.listenerNode.positionZ.value = p[2];
      this.listenerNode.forwardX.value = f[0];
      this.listenerNode.forwardY.value = f[1];
      this.listenerNode.forwardZ.value = f[2];
      this.listenerNode.upX.value = 0;
      this.listenerNode.upY.value = 1;
      this.listenerNode.upZ.value = 0;
    } else {
      this.listenerNode.setPosition(p[0], p[1], p[2]);
      this.listenerNode.setOrientation(f[0], f[1], f[2], 0, 1, 0);
    }
  }

  setZone(zoneId) {
    if (this.zone === zoneId || !this.context) return;
    this.zone = zoneId;
    this.convolver.buffer = REVERB_PRESETS[zoneId]?.(this.context) || makeImpulseResponse(this.context, REVERB_PRESETS.outdoor.params);
    this.reverbGain.gain.value = REVERB_PRESETS[zoneId]?.params?.wet ?? 0.0;
  }

  loop(id, { url, gain = 0.5, position = null } = {}) {
    if (!this.context) return;
    if (this.activeLoops.has(id)) return;
    const audio = new Audio();
    audio.src = url;
    audio.loop = true;
    audio.crossOrigin = 'anonymous';
    audio.play().catch(() => {});
    const source = this.context.createMediaElementSource(audio);
    const g = this.context.createGain();
    g.gain.value = gain;
    let endNode = g;
    let panner = null;
    if (position) {
      panner = this.context.createPanner();
      panner.panningModel = 'HRTF';
      panner.distanceModel = 'inverse';
      panner.refDistance = 4;
      panner.maxDistance = 50;
      panner.rolloffFactor = 1;
      if ('positionX' in panner) {
        panner.positionX.value = position[0];
        panner.positionY.value = position[1];
        panner.positionZ.value = position[2];
      } else {
        panner.setPosition(position[0], position[1], position[2]);
      }
      g.connect(panner);
      endNode = panner;
    }
    source.connect(g);
    endNode.connect(this.dryGain);
    endNode.connect(this.convolver);
    this.activeLoops.set(id, { audio, source, gain: g, panner });
  }

  stopLoop(id) {
    const entry = this.activeLoops.get(id);
    if (!entry) return;
    entry.audio.pause();
    entry.source.disconnect();
    entry.gain.disconnect();
    entry.panner?.disconnect();
    this.activeLoops.delete(id);
  }

  stopAll() {
    for (const id of this.activeLoops.keys()) this.stopLoop(id);
  }

  applyBiomeAmbient(biome) {
    const preset = BIOME_AMBIENT[biome];
    this.stopAll();
    if (!preset) return;
    for (const layer of preset) this.loop(layer.id, layer);
  }
}

const REVERB_PRESETS = {
  outdoor: makeReverbPresetFactory({ duration: 1.2, decay: 2.5, wet: 0.06 }),
  cave: makeReverbPresetFactory({ duration: 3.5, decay: 1.5, wet: 0.45 }),
  indoor: makeReverbPresetFactory({ duration: 1.0, decay: 3, wet: 0.18 }),
  cathedral: makeReverbPresetFactory({ duration: 5.5, decay: 1.2, wet: 0.55 }),
  underwater: makeReverbPresetFactory({ duration: 2.5, decay: 0.9, wet: 0.7 }),
};

function makeReverbPresetFactory(params) {
  const fn = (ctx) => makeImpulseResponse(ctx, params);
  fn.params = params;
  return fn;
}

function makeImpulseResponse(ctx, { duration = 1.5, decay = 2 } = {}) {
  const sampleRate = ctx.sampleRate;
  const length = Math.max(1, Math.floor(sampleRate * duration));
  const impulse = ctx.createBuffer(2, length, sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, decay);
    }
  }
  return impulse;
}

export const BIOME_AMBIENT = {
  forest: [],
  snow: [],
  desert: [],
  coast: [],
  city: [],
  cave: [],
  meadow: [],
  volcanic: [],
  mountain: [],
};

export class ReverbZone {
  constructor({ shape = 'sphere', center = [0, 0, 0], size = 8, preset = 'outdoor' } = {}) {
    this.shape = shape;
    this.center = center;
    this.size = size;
    this.preset = preset;
  }

  contains(position) {
    const dx = position[0] - this.center[0];
    const dy = position[1] - this.center[1];
    const dz = position[2] - this.center[2];
    if (this.shape === 'sphere') return Math.hypot(dx, dy, dz) <= this.size;
    return Math.abs(dx) <= this.size && Math.abs(dy) <= this.size && Math.abs(dz) <= this.size;
  }
}
