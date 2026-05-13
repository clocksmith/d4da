import { TIME_PROPS } from '../sceneprops.js';

export function compileEnvironment(node, spec) {
  const t = TIME_PROPS[node.params.time] || TIME_PROPS.noon;
  spec.environment = spec.environment || {};
  spec.environment.sun = spec.environment.sun || { direction: t.light.direction, color: t.light.color, intensity: t.light.intensity };
  spec.environment.windDirection = spec.environment.windDirection || [1, 0, 0.3];
  spec.environment.windStrength = spec.environment.windStrength ?? (node.params.features?.hasFog ? 1.0 : 0.4);
  spec.environment.atmosphere = spec.environment.atmosphere || 'gradient';
  spec.environment.celestial = t.celestial;
  spec.environment.time = node.params.time;
  if (node.params.features?.hasRain) spec.environment.weather = 'rain';
  else if (node.params.features?.hasFog) spec.environment.weather = 'fog';
}
