export class Timeline {
  constructor() {
    this.tracks = new Map();
    this.time = 0;
  }

  addTrack(name, keyframes) {
    this.tracks.set(name, normalizeKeyframes(keyframes));
  }

  setTime(t) { this.time = t; }
  step(dt) { this.time += dt; }

  sample(name) {
    const track = this.tracks.get(name);
    if (!track) return null;
    return sampleTrack(track, this.time);
  }
}

function normalizeKeyframes(keyframes) {
  return keyframes.slice().sort((a, b) => a.time - b.time);
}

function sampleTrack(track, time) {
  if (!track.length) return null;
  if (time <= track[0].time) return track[0].value;
  if (time >= track[track.length - 1].time) return track[track.length - 1].value;
  for (let i = 0; i < track.length - 1; i++) {
    const a = track[i], b = track[i + 1];
    if (time >= a.time && time <= b.time) {
      const t = (time - a.time) / Math.max(1e-6, b.time - a.time);
      return interp(a.value, b.value, t, a.interpolation || 'linear');
    }
  }
  return track[0].value;
}

function interp(a, b, t, mode) {
  if (typeof a === 'number') return lerp(a, b, ease(t, mode));
  if (Array.isArray(a) && a.length === b.length) {
    return a.map((v, i) => lerp(v, b[i], ease(t, mode)));
  }
  return t < 1 ? a : b;
}

function lerp(a, b, t) { return a + (b - a) * t; }
function ease(t, mode) {
  switch (mode) {
    case 'easeInOut': return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    case 'easeIn': return t * t;
    case 'easeOut': return 1 - Math.pow(1 - t, 2);
    case 'step': return t < 1 ? 0 : 1;
    default: return t;
  }
}

export class AnimationMixer {
  constructor() {
    this.actions = new Map();
  }

  add(name, action) {
    this.actions.set(name, { ...action, weight: action.weight ?? 1, time: 0, playing: false });
  }

  play(name) {
    const a = this.actions.get(name);
    if (a) { a.playing = true; a.time = 0; }
  }

  step(dt) {
    for (const a of this.actions.values()) {
      if (!a.playing) continue;
      a.time += dt * (a.speed ?? 1);
      if (a.duration && a.time >= a.duration) {
        if (a.loop) a.time = a.time % a.duration;
        else { a.playing = false; a.time = a.duration; }
      }
    }
  }
}
