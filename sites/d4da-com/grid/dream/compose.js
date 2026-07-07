import { selectPriors } from './select-priors.js';
import { SCENE_COMPONENTS } from './catalog.js';
import { SCENE_PROFILE } from './profile.js';
import { BIOME_PROPS } from './sceneprops.js';
import { buildWorldPlan } from './intent-world.js';
import { mulberry32, nowIso } from './util.js';

const FEATURE_TO_COMPONENT = {
  hasEiffelTower: 'scene/eiffel-tower',
  hasCrossing: 'scene/crossing',
  hasFlyingIslands: 'scene/flying-islands',
  hasBedroom: 'scene/bedroom',
  hasCoral: 'scene/coral-reef',
  hasFish: 'scene/fish',
  hasSubmarine: 'scene/submarine',
  hasDoor: 'scene/red-door',
  hasVillage: 'scene/village',
  hasSubway: 'scene/subway',
  hasClockTower: 'scene/clocktower',
  hasCabin: 'scene/cabin',
  hasLake: 'scene/lake',
  hasFire: 'scene/scatter-fire',
  hasFireflies: 'scene/scatter-fireflies',
  hasTowers: 'scene/tower-ring',
  hasArch: 'scene/arch',
  hasRing: 'scene/stone-circle',
  hasNeon: 'scene/neon-pillars',
  hasTemple: 'scene/temple',
  hasLighthouse: 'scene/lighthouse',
  hasWindmill: 'scene/windmill',
  hasRuins: 'scene/ruins',
  hasStatue: 'scene/statue',
  hasBridge: 'scene/bridge',
  hasFountain: 'scene/fountain',
  hasDock: 'scene/dock',
  hasBoat: 'scene/boat',
  hasDeadTrees: 'scene/scatter-deadtrees',
  hasCherryBlossom: 'scene/scatter-cherryblossom',
  hasMushrooms: 'scene/scatter-mushrooms',
  hasGraves: 'scene/scatter-graves',
  hasLanterns: 'scene/scatter-lanterns',
  hasCrystals: 'scene/scatter-crystals',
  hasWaterfall: 'scene/waterfall',
  hasAurora: 'scene/aurora',
  hasRoad: 'scene/road',
  hasSnowman: 'scene/snowman',
  hasFlag: 'scene/flag',
  hasStars: 'scene/stars',
  hasGodRays: 'scene/godrays',
};

function isAlwaysTag(c) { return (c.tags || []).includes('always'); }

const FEATURE_GATED = new Map([
  ['scene/eiffel-tower', (f) => f.hasEiffelTower],
  ['scene/crossing', (f) => f.hasCrossing],
  ['scene/flying-islands', (f) => f.hasFlyingIslands],
  ['scene/bedroom', (f) => f.hasBedroom],
  ['scene/coral-reef', (f) => f.hasCoral || f.hasUnderwater],
  ['scene/fish', (f) => f.hasFish],
  ['scene/submarine', (f) => f.hasSubmarine],
  ['scene/red-door', (f) => f.hasDoor],
  ['scene/village', (f) => f.hasVillage],
  ['scene/subway', (f) => f.hasSubway],
  ['scene/clocktower', (f) => f.hasClockTower],
  ['scene/cabin', (f) => f.hasCabin],
  ['scene/lake', (f, _b, bp) => f.hasLake || bp?.includeLake],
  ['scene/scatter-fire', (f, _b, bp) => f.hasFire || bp?.includeFire],
  ['scene/scatter-fireflies', (f) => f.hasFireflies],
  ['scene/tower-ring', (f) => f.hasTowers],
  ['scene/arch', (f) => f.hasArch],
  ['scene/stone-circle', (f) => f.hasRing],
  ['scene/neon-pillars', (f, b) => f.hasNeon || b === 'city'],
  ['scene/celestial', (f) => f.hasMoon || f.hasSunBody],
  ['scene/temple', (f) => f.hasTemple],
  ['scene/lighthouse', (f) => f.hasLighthouse],
  ['scene/windmill', (f) => f.hasWindmill],
  ['scene/ruins', (f) => f.hasRuins],
  ['scene/statue', (f) => f.hasStatue],
  ['scene/bridge', (f) => f.hasBridge],
  ['scene/fountain', (f) => f.hasFountain],
  ['scene/dock', (f, _b, bp) => f.hasDock || (bp?.includeLake && f.hasBoat)],
  ['scene/boat', (f, _b, bp) => f.hasBoat || (bp?.includeLake && f.hasDock)],
  ['scene/scatter-deadtrees', (f) => f.hasDeadTrees],
  ['scene/scatter-cherryblossom', (f) => f.hasCherryBlossom],
  ['scene/scatter-mushrooms', (f) => f.hasMushrooms],
  ['scene/scatter-graves', (f) => f.hasGraves],
  ['scene/scatter-lanterns', (f) => f.hasLanterns],
  ['scene/scatter-crystals', (f, b) => f.hasCrystals || b === 'cave'],
  ['scene/waterfall', (f) => f.hasWaterfall],
  ['scene/aurora', (f, b, _bp, _t, moods) => f.hasAurora || (b === 'snow' && (moods?.includes('magical') || moods?.includes('eerie')))],
  ['scene/road', (f) => f.hasRoad],
  ['scene/snowman', (f) => f.hasSnowman],
  ['scene/flag', (f) => f.hasFlag],
  ['scene/stars', (f) => f.hasStars],
  ['scene/godrays', (f) => f.hasGodRays],
]);

function isFeatureGated(componentId, features, biomeProps, biome, moods) {
  const gate = FEATURE_GATED.get(componentId);
  if (!gate) return false;
  return !gate(features, biome, biomeProps, null, moods);
}

const TREELESS_BIOMES = new Set(['city', 'cave', 'room', 'void', 'underwater', 'sky']);

export function compose({ intentText, profile = SCENE_PROFILE, components = SCENE_COMPONENTS, seed = 1, semanticHints = [], dopplerHints = null }) {
  const worldPlan = buildWorldPlan(intentText, { semanticHints, dopplerHints });
  const { time, biome, secondaryBiome, features, moods, density, cameraIntent } = worldPlan;
  const colorHit = worldPlan.color;
  const rng = mulberry32(seed);

  const ranked = selectPriors({ intentText, components, profile });
  const selected = new Map();

  for (const r of ranked) {
    if (isAlwaysTag(r.component)) selected.set(r.component.componentId, r.component);
  }

  for (const planned of worldPlan.components || []) {
    const c = components.find((cc) => cc.componentId === planned.componentId);
    if (c) selected.set(planned.componentId, c);
  }

  for (const [feature, componentId] of Object.entries(FEATURE_TO_COMPONENT)) {
    if (features[feature]) {
      const c = components.find((cc) => cc.componentId === componentId);
      if (c) selected.set(componentId, c);
    }
  }

  if (features.hasMoon || features.hasSunBody || features.hasTwoMoons || features.hasStars) {
    const c = components.find((cc) => cc.componentId === 'scene/celestial');
    if (c) selected.set('scene/celestial', c);
  }

  const biomeProps = BIOME_PROPS[biome];
  if (biomeProps?.includeLake) {
    const c = components.find((cc) => cc.componentId === 'scene/lake');
    if (c) selected.set('scene/lake', c);
  }
  if (biomeProps?.includeFire) {
    const c = components.find((cc) => cc.componentId === 'scene/scatter-fire');
    if (c) selected.set('scene/scatter-fire', c);
  }
  if (biomeProps?.includeCityLights) {
    const c = components.find((cc) => cc.componentId === 'scene/scatter-citylights');
    if (c) selected.set('scene/scatter-citylights', c);
  }

  if (biome === 'cave' && !selected.has('scene/scatter-crystals')) {
    const c = components.find((cc) => cc.componentId === 'scene/scatter-crystals');
    if (c) selected.set('scene/scatter-crystals', c);
  }
  if (biome === 'snow' && (moods.includes('magical') || moods.includes('eerie')) && features.hasAurora !== false) {
    const c = components.find((cc) => cc.componentId === 'scene/aurora');
    if (c && features.hasAurora) selected.set('scene/aurora', c);
  }
  if (moods.includes('eerie') && !selected.has('scene/scatter-deadtrees')) {
    const c = components.find((cc) => cc.componentId === 'scene/scatter-deadtrees');
    if (c) selected.set('scene/scatter-deadtrees', c);
  }
  if (moods.includes('cozy') && !selected.has('scene/scatter-lanterns') && (features.hasCabin || biome === 'forest')) {
    const c = components.find((cc) => cc.componentId === 'scene/scatter-lanterns');
    if (c) selected.set('scene/scatter-lanterns', c);
  }
  if (moods.includes('ancient') && !selected.has('scene/ruins') && !features.hasTemple && !features.hasRuins) {
    const c = components.find((cc) => cc.componentId === 'scene/ruins');
    if (c) selected.set('scene/ruins', c);
  }
  if (moods.includes('apocalyptic') && !selected.has('scene/scatter-deadtrees')) {
    const c = components.find((cc) => cc.componentId === 'scene/scatter-deadtrees');
    if (c) selected.set('scene/scatter-deadtrees', c);
  }

  for (const r of ranked) {
    if (selected.size >= (profile.capacity?.meshes || 60)) break;
    if (selected.has(r.component.componentId)) continue;
    if (r.component.componentId === 'scene/world-objects' && !worldPlan.objects?.length) continue;
    if (isFeatureGated(r.component.componentId, features, biomeProps, biome, moods)) continue;
    if (r.score < 0.05) continue;
    selected.set(r.component.componentId, r.component);
  }

  if ((worldPlan.objects || []).some((o) => o.kind === 'door' && o.count > 1)) {
    selected.delete('scene/red-door');
  }

  if (TREELESS_BIOMES.has(biome) || worldPlan.directives?.defaultOutdoorScatter === false) selected.delete('scene/scatter-trees');

  const trees = components.find((c) => c.componentId === 'scene/scatter-trees');
  if (trees && !selected.has('scene/scatter-trees') && !TREELESS_BIOMES.has(biome) && worldPlan.directives?.defaultOutdoorScatter !== false) {
    selected.set('scene/scatter-trees', trees);
  }
  if (biome === 'city') {
    const lights = components.find((c) => c.componentId === 'scene/scatter-citylights');
    if (lights) selected.set('scene/scatter-citylights', lights);
  }

  if (biome === 'underwater') {
    for (const id of ['scene/coral-reef', 'scene/fish']) {
      const c = components.find((cc) => cc.componentId === id);
      if (c) selected.set(id, c);
    }
  }
  if (biome === 'sky') {
    const c = components.find((cc) => cc.componentId === 'scene/flying-islands');
    if (c) selected.set('scene/flying-islands', c);
  }
  if (biome === 'void' && features.hasDoor) {
    const c = components.find((cc) => cc.componentId === 'scene/red-door');
    if (c) selected.set('scene/red-door', c);
  }

  const nodes = [];
  let nid = 0;
  for (const componentId of selected.keys()) {
    nodes.push({
      nodeId: `n${++nid}`,
      componentId,
      version: '0.2.0',
      params: {
        time,
        biome,
        secondaryBiome,
        features,
        moods,
        density,
        color: colorHit,
        cameraIntent,
        worldPlan,
        seed: (rng() * 999) | 0,
      },
    });
  }

  return {
    graphId: `cg_scene_${seed.toString(36)}`,
    createdAt: nowIso(),
    intentText,
    profileId: profile.profileId,
    nodes,
    provenance: { time, biome, secondaryBiome, features, moods, density, color: colorHit, cameraIntent, worldPlan },
  };
}
