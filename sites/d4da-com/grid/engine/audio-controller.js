import { AudioEngine } from './audio.js';

export class AudioController {
  constructor() {
    this.engine = new AudioEngine();
    this.armed = false;
    this.lastZone = null;
    this.lastAudioRef = null;
  }

  armOnUserGesture(target = window) {
    if (this.armed || this._handler) return;
    const handler = async () => {
      try {
        await this.engine.ensure();
        this.armed = true;
      } catch (e) {
        console.warn('audio init failed:', e);
      }
    };
    this._handler = handler;
    target.addEventListener('pointerdown', handler, { once: true });
    target.addEventListener('keydown', handler, { once: true });
  }

  applySceneAudio(sceneAudio) {
    if (!sceneAudio || !this.armed) {
      this.lastAudioRef = sceneAudio || null;
      return;
    }
    if (sceneAudio === this.lastAudioRef) return;
    this.lastAudioRef = sceneAudio;
    this.engine.stopAll();
    this.lastZone = null;
    if (Array.isArray(sceneAudio.ambient)) {
      for (const layer of sceneAudio.ambient) {
        if (!layer.url) continue;
        this.engine.loop(layer.id || layer.url, {
          url: layer.url,
          gain: layer.gain ?? 0.5,
          position: layer.position || null,
        });
      }
    }
  }

  update(scene, dt) {
    if (!this.armed) return;
    this.engine.setListener(scene.camera);
    if (scene.audio !== this.lastAudioRef) this.applySceneAudio(scene.audio);
    if (scene.audio?.zones?.length) {
      const zone = pickZone(scene.audio.zones, scene.camera.position);
      if (zone && zone.preset !== this.lastZone) {
        this.engine.setZone(zone.preset);
        this.lastZone = zone.preset;
      }
    }
  }
}

function pickZone(zones, position) {
  for (const z of zones) {
    if (zoneContains(z, position)) return z;
  }
  return zones[0] || null;
}

function zoneContains(zone, p) {
  const c = zone.center || [0, 0, 0];
  const dx = (p?.[0] || 0) - c[0];
  const dy = (p?.[1] || 0) - c[1];
  const dz = (p?.[2] || 0) - c[2];
  if (zone.shape === 'box') {
    const s = zone.size ?? 8;
    return Math.abs(dx) <= s && Math.abs(dy) <= s && Math.abs(dz) <= s;
  }
  return Math.hypot(dx, dy, dz) <= (zone.size ?? 8);
}
