import { applyMoodToRender, applyColorToScene } from './sceneprops.js';

export function synthesizeV3(spec, provenance) {
  if (!spec || typeof spec !== 'object') return spec;
  spec.version = 3;
  spec.environment = spec.environment || environmentFromProvenance(provenance);
  spec.lights = spec.lights || [];
  spec.particles = spec.particles || [];
  spec.decals = spec.decals || [];
  spec.paths = spec.paths || [];
  spec.probes = spec.probes || [];
  synthLights(spec, provenance);
  synthParticles(spec, provenance);
  synthAudio(spec, provenance);
  synthDecals(spec, provenance);
  synthPaths(spec, provenance);
  synthProbes(spec, provenance);
  synthRender(spec, provenance);
  enrichEnvironment(spec, provenance);
  if (provenance?.moods?.length) applyMoodToRender(spec, provenance.moods);
  if (provenance?.color) applyColorToScene(spec, provenance.color);
  return spec;
}

function environmentFromProvenance(p) {
  const weather = p?.features?.hasLightning
    ? 'storm'
    : p?.features?.hasRain
      ? 'rain'
      : p?.features?.hasFog
        ? 'fog'
        : p?.biome === 'underwater'
          ? 'underwater'
          : null;
  return {
    sun: null,
    moon: p?.time === 'night' || p?.time === 'midnight' || p?.features?.hasMoon
      ? { intensity: 0.55, count: p?.features?.hasTwoMoons ? 2 : 1 }
      : null,
    windDirection: [1, 0, 0.3],
    windStrength: p?.features?.hasFog ? 1.0 : 0.4,
    atmosphere: p?.biome === 'underwater' ? 'underwater' : p?.biome === 'void' || p?.biome === 'room' ? 'interior' : 'gradient',
    weather,
    time: p?.time || 'noon',
    biome: p?.biome || 'forest',
  };
}

function enrichEnvironment(spec, p) {
  if (!p || !spec.environment) return;
  const env = spec.environment;
  env.time = env.time || p.time || 'noon';
  env.biome = env.biome || p.biome || 'forest';
  if (!env.weather) {
    if (p.features?.hasLightning) env.weather = 'storm';
    else if (p.features?.hasRain) env.weather = 'rain';
    else if (p.features?.hasFog) env.weather = 'fog';
    else if (p.biome === 'underwater') env.weather = 'underwater';
    else if (p.biome === 'snow') env.weather = 'snow';
    else if (p.biome === 'volcanic') env.weather = 'ash';
  }
  if (env.windStrength == null) {
    env.windStrength = p.biome === 'coast' ? 1.2 : p.features?.hasFog ? 1.0 : 0.4;
  }
  if (!env.sun) {
    env.sun = sunFromTime(p.time);
  }
  if (!env.moon && (p.features?.hasMoon || p.features?.hasTwoMoons)) {
    env.moon = { intensity: p.features?.hasTwoMoons ? 0.75 : 0.55, count: p.features?.hasTwoMoons ? 2 : 1 };
  }
}

function sunFromTime(time) {
  const presets = {
    midnight: null,
    night: null,
    dusk: { elevationDeg: 12, azimuthDeg: 250, intensity: 6, color: [1, 0.55, 0.32] },
    dawn: { elevationDeg: 14, azimuthDeg: 80, intensity: 7, color: [1, 0.85, 0.6] },
    overcast: { elevationDeg: 30, azimuthDeg: 180, intensity: 4, color: [0.9, 0.92, 0.95] },
    noon: { elevationDeg: 60, azimuthDeg: 180, intensity: 12, color: [1, 0.98, 0.92] },
  };
  return presets[time] || presets.noon;
}

function synthLights(spec, p) {
  if (!p) return;
  const f = p.features || {};
  const moods = p.moods || [];
  if (f.hasFire) {
    spec.lights.push({ type: 'point', position: [0, 1.0, 0], color: [1, 0.55, 0.18], intensity: 14, range: 12, source: 'inferred:fire' });
  }
  if (f.hasCabin) {
    spec.lights.push({ type: 'point', position: [4.5, 1.4, 6.0], color: [1, 0.85, 0.45], intensity: 6, range: 9, source: 'inferred:cabin_window' });
  }
  if (p.biome === 'city' || f.hasNeon) {
    spec.lights.push({ type: 'point', position: [10, 4, 0],  color: [1, 0.4, 0.85], intensity: 12, range: 14, source: 'inferred:neon' });
    spec.lights.push({ type: 'point', position: [-3, 4, 6],  color: [0.3, 1, 0.55], intensity: 12, range: 14, source: 'inferred:neon' });
    spec.lights.push({ type: 'point', position: [6,  4, -6], color: [0.3, 0.7, 1], intensity: 12, range: 14, source: 'inferred:neon' });
  }
  if (f.hasEiffelTower) {
    spec.lights.push({ type: 'point', position: [0, 18, -0.5], color: [1, 0.75, 0.36], intensity: 18, range: 50, source: 'inferred:eiffel_lamps' });
  }
  if (f.hasCrossing) {
    spec.lights.push({ type: 'point', position: [-6.5, 3.4, -6.5], color: [0.3, 1, 0.55], intensity: 5, range: 7, source: 'inferred:traffic_signal' });
    spec.lights.push({ type: 'point', position: [6.5, 3.4, 6.5], color: [1, 0.28, 0.2], intensity: 5, range: 7, source: 'inferred:traffic_signal' });
  }
  if (f.hasBedroom || p.biome === 'room') {
    spec.lights.push({ type: 'point', position: [-3.8, 2.4, -2.6], color: [1, 0.76, 0.45], intensity: 7, range: 10, source: 'inferred:bedroom_lamp' });
  }
  if (p.biome === 'underwater' || f.hasCoral || f.hasFish) {
    spec.lights.push({ type: 'point', position: [0, 3.5, 0], color: [0.25, 0.85, 1], intensity: 7, range: 24, source: 'inferred:underwater_caustic' });
    spec.lights.push({ type: 'point', position: [-7, 1.2, 5], color: [1, 0.35, 0.48], intensity: 3, range: 8, source: 'inferred:coral_glow' });
  }
  if (f.hasSubway) {
    spec.lights.push({ type: 'point', position: [0, 5.5, -10], color: [0.3, 0.7, 1], intensity: 12, range: 18, source: 'inferred:subway_lights' });
    spec.lights.push({ type: 'point', position: [0, 5.5, 10], color: [0.3, 0.7, 1], intensity: 12, range: 18, source: 'inferred:subway_lights' });
  }
  if (f.hasStars) {
    spec.lights.push({ type: 'point', position: [0, 38, 0], color: [0.55, 0.65, 1], intensity: 3, range: 80, source: 'inferred:starlight' });
  }
  if (f.hasFireflies) {
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      spec.lights.push({
        type: 'point',
        position: [Math.cos(a) * 6, 1.6, Math.sin(a) * 6],
        color: [1, 0.92, 0.55],
        intensity: 2.2,
        range: 5,
        source: 'inferred:firefly',
      });
    }
  }
  if (f.hasTemple) {
    spec.lights.push({ type: 'point', position: [-10, 3.0, 0], color: [1, 0.78, 0.45], intensity: 9, range: 14, source: 'inferred:temple_interior' });
    spec.lights.push({ type: 'point', position: [-6, 1.2, 4], color: [1, 0.65, 0.3], intensity: 4, range: 7, source: 'inferred:temple_brazier' });
    spec.lights.push({ type: 'point', position: [-6, 1.2, -4], color: [1, 0.65, 0.3], intensity: 4, range: 7, source: 'inferred:temple_brazier' });
  }
  if (f.hasBridge) {
    spec.lights.push({ type: 'point', position: [-7, 1.5, 8], color: [1, 0.7, 0.35], intensity: 4, range: 6, source: 'inferred:bridge_lamp' });
    spec.lights.push({ type: 'point', position: [7, 1.5, 8], color: [1, 0.7, 0.35], intensity: 4, range: 6, source: 'inferred:bridge_lamp' });
  }
  if (f.hasFountain) {
    spec.lights.push({ type: 'point', position: [6, 0.6, 4], color: [0.6, 0.85, 1], intensity: 3, range: 5, source: 'inferred:fountain_glow' });
  }
  if (f.hasDock) {
    spec.lights.push({ type: 'point', position: [-12, 1.6, -2], color: [1, 0.78, 0.4], intensity: 5, range: 8, source: 'inferred:dock_lantern' });
  }
  if (f.hasGraves || moods.includes('eerie')) {
    spec.lights.push({ type: 'point', position: [-4, 0.5, -8], color: [0.45, 0.65, 1], intensity: 2.4, range: 7, source: 'inferred:graveyard_haze' });
    spec.lights.push({ type: 'point', position: [4, 0.5, -8], color: [0.5, 0.7, 1], intensity: 2.4, range: 7, source: 'inferred:graveyard_haze' });
  }
  if (f.hasCrystals || p.biome === 'cave') {
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.3;
      spec.lights.push({
        type: 'point',
        position: [Math.cos(a) * 7, 0.8, Math.sin(a) * 7],
        color: [0.55, 0.85, 1],
        intensity: 3,
        range: 6,
        source: 'inferred:crystal_glow',
      });
    }
  }
  if (f.hasWaterfall) {
    spec.lights.push({ type: 'point', position: [-6, 1.2, -10], color: [0.6, 0.85, 1], intensity: 4, range: 8, source: 'inferred:waterfall_mist' });
  }
  if (f.hasAurora) {
    spec.lights.push({ type: 'point', position: [0, 30, 0], color: [0.4, 1, 0.7], intensity: 6, range: 60, source: 'inferred:aurora_glow' });
  }
  if (f.hasLightning) {
    spec.lights.push({ type: 'point', position: [0, 35, 0], color: [0.85, 0.92, 1], intensity: 28, range: 80, flicker: true, source: 'inferred:lightning_strike' });
  }
  if (f.hasRuins && !f.hasTemple) {
    spec.lights.push({ type: 'point', position: [0, 0.5, 0], color: [0.6, 0.55, 0.5], intensity: 1.6, range: 8, source: 'inferred:ruin_ambient' });
  }
  if (f.hasMushrooms && moods.includes('magical')) {
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      spec.lights.push({
        type: 'point',
        position: [Math.cos(a) * 5, 0.4, Math.sin(a) * 5],
        color: [0.6, 1, 0.85],
        intensity: 1.4,
        range: 4,
        source: 'inferred:mushroom_glow',
      });
    }
  }
  if (p.biome === 'swamp') {
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.5;
      spec.lights.push({
        type: 'point',
        position: [Math.cos(a) * 9, 0.6, Math.sin(a) * 9],
        color: [0.5, 0.95, 0.6],
        intensity: 1.8,
        range: 5,
        source: 'inferred:swamp_wisp',
      });
    }
  }
}

function synthParticles(spec, p) {
  if (!p) return;
  const f = p.features || {};
  const moods = p.moods || [];
  if (f.hasFire || p.biome === 'volcanic') {
    spec.particles.push({ preset: 'fire', position: [0, 0.5, 0], capacity: 256, source: 'inferred:fire' });
    spec.particles.push({ preset: 'smoke', position: [0, 1.2, 0], capacity: 128, source: 'inferred:fire' });
  }
  if (f.hasCampfire && !f.hasFire) {
    spec.particles.push({ preset: 'fire', position: [0, 0.5, 0], capacity: 220, source: 'inferred:campfire' });
    spec.particles.push({ preset: 'smoke', position: [0, 1.2, 0], capacity: 96, source: 'inferred:campfire' });
  }
  if (f.hasFireflies) {
    const center = f.hasCabin ? [4.2, 1.1, 6.0] : [0, 1.5, 0];
    spec.particles.push({ preset: 'fireflies', position: center, capacity: 140, source: 'inferred:fireflies' });
  }
  if (f.hasRain) {
    spec.particles.push({ preset: 'rain', position: [0, 18, 0], capacity: 1500, source: 'inferred:rain' });
  }
  if (f.hasSnowfall || p.biome === 'snow' || (f.hasFog && p.biome === 'mountain')) {
    spec.particles.push({ preset: 'snow', position: [0, 14, 0], capacity: 1200, source: 'inferred:snow' });
  }
  if (p.biome === 'city' && (p.time === 'night' || p.time === 'midnight')) {
    spec.particles.push({ preset: 'sparks', position: [10, 4, 0], capacity: 64, source: 'inferred:city_sparks' });
  }
  if (p.biome === 'volcanic') {
    spec.particles.push({ preset: 'sparks', position: [0, 1.2, 0], capacity: 128, source: 'inferred:volcanic_ash' });
  }
  if (f.hasWaterfall) {
    spec.particles.push({ preset: 'sparks', position: [-6, 1.0, -10], capacity: 192, source: 'inferred:waterfall_spray' });
    spec.particles.push({ preset: 'smoke', position: [-6, 1.6, -10], capacity: 96, source: 'inferred:waterfall_mist' });
  }
  if (f.hasFog) {
    spec.particles.push({ preset: 'smoke', position: [0, 0.6, 0], capacity: 220, source: 'inferred:fog_drift' });
  }
  if (moods.includes('eerie') && !f.hasFog && !f.hasRain) {
    spec.particles.push({ preset: 'smoke', position: [0, 0.4, 0], capacity: 140, source: 'inferred:eerie_mist' });
  }
  if (f.hasGodRays || (f.hasFog && (p.time === 'dawn' || p.time === 'dusk'))) {
    spec.particles.push({ preset: 'fireflies', position: [0, 6, 0], capacity: 80, source: 'inferred:godray_motes' });
  }
  if (f.hasLightning) {
    spec.particles.push({ preset: 'rain', position: [0, 18, 0], capacity: 1200, source: 'inferred:storm_rain' });
    spec.particles.push({ preset: 'sparks', position: [0, 30, 0], capacity: 64, source: 'inferred:lightning_sparks' });
  }
  if (f.hasMushrooms && moods.includes('magical')) {
    spec.particles.push({ preset: 'fireflies', position: [0, 0.6, 0], capacity: 90, source: 'inferred:mushroom_spores' });
  }
  if (p.biome === 'swamp') {
    spec.particles.push({ preset: 'fireflies', position: [0, 1.2, 0], capacity: 110, source: 'inferred:swamp_wisp' });
    spec.particles.push({ preset: 'smoke', position: [0, 0.5, 0], capacity: 140, source: 'inferred:swamp_haze' });
  }
  if (p.biome === 'underwater' || f.hasFish || f.hasCoral) {
    spec.particles.push({ preset: 'fireflies', position: [0, 2.5, 0], capacity: 160, source: 'inferred:marine_snow' });
    spec.particles.push({ preset: 'smoke', position: [0, 1.0, 0], capacity: 120, source: 'inferred:underwater_drift' });
  }
  if (p.biome === 'sky' || f.hasFlyingIslands) {
    spec.particles.push({ preset: 'smoke', position: [0, 7, 0], capacity: 180, source: 'inferred:cloud_drift' });
  }
}

function synthAudio(spec, p) {
  if (spec.audio || !p) return;
  const f = p.features || {};
  const moods = p.moods || [];
  const ambient = [];
  if (p.biome === 'forest') ambient.push({ id: 'forest_wind', gain: 0.35 });
  if (p.biome === 'coast') ambient.push({ id: 'ocean', gain: 0.45 });
  if (p.biome === 'city') ambient.push({ id: 'city_hum', gain: 0.4 });
  if (p.biome === 'cave') ambient.push({ id: 'cave_drip', gain: 0.35 });
  if (p.biome === 'meadow') ambient.push({ id: 'meadow', gain: 0.3 });
  if (p.biome === 'volcanic') ambient.push({ id: 'low_rumble', gain: 0.4 });
  if (p.biome === 'snow') ambient.push({ id: 'wind_hush', gain: 0.35 });
  if (p.biome === 'swamp') ambient.push({ id: 'swamp_buzz', gain: 0.4 });
  if (p.biome === 'underwater') ambient.push({ id: 'underwater_hum', gain: 0.38 });
  if (p.biome === 'room') ambient.push({ id: 'room_tone', gain: 0.22 });
  if (p.biome === 'void') ambient.push({ id: 'silent_air', gain: 0.18 });
  if (p.biome === 'sky') ambient.push({ id: 'high_wind', gain: 0.4 });
  if (p.biome === 'desert') ambient.push({ id: 'desert_wind', gain: 0.35 });
  if (p.biome === 'mountain') ambient.push({ id: 'high_wind', gain: 0.4 });
  if (f.hasFire || f.hasCampfire) ambient.push({ id: 'fire_crackle', gain: 0.4 });
  if (f.hasRain) ambient.push({ id: 'rain', gain: 0.5 });
  if (f.hasWaterfall) ambient.push({ id: 'waterfall', gain: 0.45 });
  if (f.hasLightning) ambient.push({ id: 'thunder', gain: 0.55 });
  if (f.hasLake && !f.hasWaterfall) ambient.push({ id: 'water_lap', gain: 0.3 });
  if (f.hasFountain) ambient.push({ id: 'water_trickle', gain: 0.3 });
  if (f.hasTemple || moods.includes('ancient')) ambient.push({ id: 'low_drone', gain: 0.3 });
  if (f.hasGraves || moods.includes('eerie')) ambient.push({ id: 'eerie_pad', gain: 0.3 });
  if (moods.includes('magical')) ambient.push({ id: 'shimmer', gain: 0.25 });
  if (f.hasFireflies) ambient.push({ id: 'cricket_song', gain: 0.25 });
  if (!ambient.length) return;
  const zonePreset = p.biome === 'underwater'
    ? 'underwater'
    : p.biome === 'room' || f.hasSubway
      ? 'reverb_hall'
      : p.biome === 'cave'
    ? 'cave'
    : f.hasFog || moods.includes('eerie')
      ? 'underwater'
      : f.hasTemple || p.biome === 'volcanic'
        ? 'reverb_hall'
        : 'outdoor';
  spec.audio = {
    ambient,
    zones: [{
      shape: 'sphere',
      center: [0, 0, 0],
      size: 30,
      preset: zonePreset,
    }],
  };
}

function synthDecals(spec, p) {
  if (!p) return;
  const f = p.features || {};
  if (f.hasCabin) {
    spec.decals.push({
      id: 'cabin_path',
      position: [4, 0.02, 1],
      normal: [0, 1, 0],
      tangent: [1, 0, 0],
      size: [3.5, 1, 8],
      tint: [0.45, 0.32, 0.22, 0.85],
      opacity: 0.85,
      source: 'inferred:cabin_path',
    });
  }
  if (f.hasFire || f.hasCampfire) {
    spec.decals.push({
      id: 'fire_scorch',
      position: [0, 0.02, 0],
      normal: [0, 1, 0],
      tangent: [1, 0, 0],
      size: [4, 1, 4],
      tint: [0.18, 0.1, 0.08, 0.85],
      opacity: 0.85,
      source: 'inferred:fire_scorch',
    });
  }
  if (p.biome === 'city') {
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      spec.decals.push({
        id: `road_streak_${i}`,
        position: [Math.cos(a) * 10, 0.02, Math.sin(a) * 10],
        normal: [0, 1, 0],
        tangent: [Math.cos(a + Math.PI / 2), 0, Math.sin(a + Math.PI / 2)],
        size: [0.4, 1, 8],
        tint: [0.95, 0.95, 0.95, 0.7],
        opacity: 0.7,
        source: 'inferred:city_lane',
      });
    }
  }
  if (f.hasCrossing) {
    for (let i = -3; i <= 3; i++) {
      spec.decals.push({
        id: `crosswalk_line_${i + 3}`,
        position: [i * 1.2, 0.03, 0],
        normal: [0, 1, 0],
        tangent: [1, 0, 1],
        size: [0.45, 1, 8],
        tint: [0.95, 0.95, 0.9, 0.85],
        opacity: 0.85,
        source: 'inferred:crosswalk',
      });
    }
  }
  if (f.hasRain) {
    spec.decals.push({
      id: 'wet_pavement',
      position: [0, 0.02, 0],
      normal: [0, 1, 0],
      tangent: [1, 0, 0],
      size: [40, 1, 40],
      tint: [0.18, 0.2, 0.25, 0.55],
      opacity: 0.4,
      source: 'inferred:wetness',
    });
  }
  if (f.hasGraves) {
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      spec.decals.push({
        id: `cracked_earth_${i}`,
        position: [Math.cos(a) * 6, 0.02, Math.sin(a) * 6],
        normal: [0, 1, 0],
        tangent: [Math.cos(a + Math.PI / 2), 0, Math.sin(a + Math.PI / 2)],
        size: [3, 1, 3],
        tint: [0.18, 0.16, 0.14, 0.7],
        opacity: 0.7,
        source: 'inferred:graveyard_dirt',
      });
    }
  }
  if (f.hasRuins) {
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      spec.decals.push({
        id: `debris_${i}`,
        position: [Math.cos(a) * 5, 0.02, Math.sin(a) * 5],
        normal: [0, 1, 0],
        tangent: [Math.cos(a + Math.PI / 2), 0, Math.sin(a + Math.PI / 2)],
        size: [3.5, 1, 3.5],
        tint: [0.32, 0.28, 0.24, 0.65],
        opacity: 0.65,
        source: 'inferred:ruin_debris',
      });
    }
  }
  if (f.hasRoad) {
    spec.decals.push({
      id: 'road_overlay',
      position: [0, 0.02, 0],
      normal: [0, 1, 0],
      tangent: [1, 0, 0],
      size: [3, 1, 30],
      tint: [0.32, 0.3, 0.28, 0.8],
      opacity: 0.8,
      source: 'inferred:cobblestone_road',
    });
  }
  if (f.hasTemple) {
    spec.decals.push({
      id: 'temple_courtyard',
      position: [-10, 0.02, 0],
      normal: [0, 1, 0],
      tangent: [1, 0, 0],
      size: [12, 1, 10],
      tint: [0.45, 0.42, 0.38, 0.7],
      opacity: 0.7,
      source: 'inferred:temple_stone',
    });
  }
  if (f.hasBridge) {
    spec.decals.push({
      id: 'bridge_river',
      position: [0, 0.02, 8],
      normal: [0, 1, 0],
      tangent: [1, 0, 0],
      size: [16, 1, 4],
      tint: [0.22, 0.32, 0.42, 0.6],
      opacity: 0.6,
      source: 'inferred:river_under_bridge',
    });
  }
  if (f.hasFountain) {
    spec.decals.push({
      id: 'fountain_wet',
      position: [6, 0.02, 4],
      normal: [0, 1, 0],
      tangent: [1, 0, 0],
      size: [4, 1, 4],
      tint: [0.28, 0.34, 0.42, 0.55],
      opacity: 0.55,
      source: 'inferred:fountain_splash',
    });
  }
  if (f.hasWaterfall) {
    spec.decals.push({
      id: 'waterfall_pool',
      position: [-6, 0.02, -10],
      normal: [0, 1, 0],
      tangent: [1, 0, 0],
      size: [5, 1, 5],
      tint: [0.32, 0.42, 0.55, 0.6],
      opacity: 0.6,
      source: 'inferred:waterfall_pool',
    });
  }
}

function synthPaths(spec, p) {
  if (!p || spec.paths.length) return;
  if (p.biome === 'city') {
    spec.paths.push({
      kind: 'camera',
      points: [[18, 4, 22], [4, 6, 22], [-12, 6, 6], [-4, 4, -16], [12, 6, -8]],
      duration: 26,
      easing: 'inOutSine',
      loop: true,
      source: 'inferred:city_orbit',
    });
  } else if (p.biome === 'forest') {
    spec.paths.push({
      kind: 'camera',
      points: [[14, 5, 16], [-2, 6, 18], [-14, 7, -2], [4, 5, -14]],
      duration: 22,
      easing: 'inOutSine',
      loop: true,
      source: 'inferred:forest_walk',
    });
  } else if (p.biome === 'coast' || p.features?.hasLake) {
    spec.paths.push({
      kind: 'camera',
      points: [[16, 6, 18], [4, 8, 22], [-14, 6, 12], [-12, 4, -8]],
      duration: 20,
      easing: 'inOutSine',
      loop: true,
      source: 'inferred:shore_pan',
    });
  } else if (p.biome === 'underwater') {
    spec.paths.push({
      kind: 'camera',
      points: [[13, 4, 14], [4, 5, 10], [-8, 3.5, 6], [-5, 2.5, -12]],
      duration: 24,
      easing: 'inOutSine',
      loop: true,
      source: 'inferred:reef_drift',
    });
  } else if (p.biome === 'sky') {
    spec.paths.push({
      kind: 'camera',
      points: [[24, 12, 28], [8, 15, 20], [-16, 13, 8], [8, 10, -18]],
      duration: 24,
      easing: 'inOutSine',
      loop: true,
      source: 'inferred:island_flythrough',
    });
  }
}

function synthProbes(spec, p) {
  if (!p || spec.probes.length) return;
  if (p.biome === 'city' || p.biome === 'cave' || p.biome === 'room' || p.biome === 'underwater' || p.features?.hasCabin) {
    const center = p.biome === 'city'
      ? [0, 5, 0]
      : p.biome === 'room'
        ? [0, 2.2, 0]
        : p.biome === 'underwater'
          ? [0, 2.5, 0]
          : p.features?.hasCabin ? [4, 1.6, 4] : [0, 1.6, 0];
    spec.probes.push({
      id: 'main_probe',
      position: center,
      influence: 30,
      source: 'inferred:auto_place',
    });
  }
  if (p.biome === 'forest' || p.biome === 'meadow') {
    spec.probes.push({
      id: 'outdoor_probe',
      position: [0, 4, 0],
      influence: 60,
      source: 'inferred:auto_place',
    });
  }
}

function synthRender(spec, p) {
  if (!p) return;
  const features = p.features || {};
  const render = spec.render || {};
  const lowLight = p.time === 'night' || p.time === 'midnight' || p.time === 'dusk';
  const luminous = features.hasNeon || features.hasFire || features.hasFireflies || features.hasFish || features.hasStars || p.biome === 'volcanic' || p.biome === 'city' || p.biome === 'underwater';
  render.exposure ??= exposureFor(p.time, p.biome, features);
  render.tonemap ??= 'agx';
  render.bloomIntensity ??= luminous ? 0.62 : lowLight ? 0.42 : 0.28;
  render.volumetricStrength ??= features.hasFog || p.biome === 'snow' || p.biome === 'volcanic' || p.biome === 'underwater' ? 1.25 : 0.85;
  render.vignette ??= p.biome === 'city' || p.biome === 'void' || lowLight ? 0.18 : 0.1;
  render.vignetteSoftness ??= 0.52;
  render.filmGrain ??= p.time === 'midnight' || p.biome === 'volcanic' ? 0.008 : 0.004;
  render.chromaticAberration ??= features.hasNeon || p.biome === 'underwater' ? 0.0022 : 0.0007;
  render.lensFlare ??= luminous ? 0.1 : 0.025;
  render.dither ??= 0.001;
  render.sharpen ??= 0.05;
  render.taa = render.taa ?? true;
  render.taaSharpen ??= 0.1;
  render.motionBlur ??= 0;
  render.dofStrength ??= features.hasCabin || p.biome === 'room' ? 0.025 : p.biome === 'city' ? 0.035 : 0.03;
  render.dofFocus ??= features.hasCabin || p.biome === 'room' ? 13 : p.biome === 'city' ? 28 : 20;
  render.dofRange ??= features.hasCabin || p.biome === 'room' ? 16 : 26;
  if (!render.lift) render.lift = p.biome === 'volcanic' ? [0.01, 0, 0] : [0, 0, 0];
  if (!render.gamma) render.gamma = p.biome === 'snow' ? [0.96, 0.98, 1.02] : [1, 1, 1];
  if (!render.gain) {
    render.gain = p.biome === 'city'
      ? [0.95, 1.02, 1.12]
      : p.biome === 'underwater'
        ? [0.75, 1.05, 1.22]
        : p.biome === 'void'
          ? [1.06, 1.06, 1.04]
      : p.biome === 'volcanic'
        ? [1.14, 0.92, 0.82]
        : [1, 1, 1];
  }
  spec.render = render;
}

function exposureFor(time, biome, features) {
  if (features?.hasNeon) return 1.35;
  if (biome === 'volcanic') return 1.1;
  if (biome === 'underwater') return 1.18;
  if (biome === 'void') return 0.92;
  if (biome === 'room') return 1.05;
  switch (time) {
    case 'midnight': return 1.45;
    case 'night': return 1.28;
    case 'dusk': return 1.08;
    case 'dawn': return 1.02;
    case 'overcast': return 0.95;
    default: return features?.hasFog ? 0.94 : 1.0;
  }
}
