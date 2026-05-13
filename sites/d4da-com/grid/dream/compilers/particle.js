import { PARTICLE_PRESETS } from '../../engine/particles.js';

export function compileParticleEmitter(node, spec) {
  spec.particles = spec.particles || [];
  const presetId = node.params.preset || node.preset || 'fire';
  const preset = PARTICLE_PRESETS[presetId] || PARTICLE_PRESETS.fire;
  spec.particles.push({
    id: node.params.id || `emitter_${spec.particles.length}`,
    preset: presetId,
    position: node.params.position || [0, 0.5, 0],
    capacity: node.params.capacity ?? 1024,
    overrides: node.params.overrides || null,
    radius: node.params.radius ?? 0.5,
    base: { ...preset, ...(node.params.overrides || {}) },
  });
}
