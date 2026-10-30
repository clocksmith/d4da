// Staged visual metaphors share the existing terrain, projection, and renderers.
function randomFrom(seed) {
  let value = 2166136261;
  for (const char of String(seed)) value = Math.imul(value ^ char.charCodeAt(0), 16777619);
  return () => { value += 0x6D2B79F5; let n = value; n = Math.imul(n ^ n >>> 15, n | 1); n ^= n + Math.imul(n ^ n >>> 7, n | 61); return ((n ^ n >>> 14) >>> 0) / 4294967296; };
}
const smooth = t => (t = Math.max(0, Math.min(1, t)), t * t * (3 - 2 * t));

export function createSceneController(seed, themeIds) {
  const random = randomFrom(seed);
  let bag = [], previous = null, revision = 0;
  const history = [];
  let historyIndex = -1;
  const scene = { seed, themeId: null, elapsed: 0, duration: 7, paused: false, passDone: false, automatic: true, variant: null };
  function nextThemeId() {
    if (!bag.length) {
      bag = ['neutral', ...themeIds];
      for (let i = bag.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [bag[i], bag[j]] = [bag[j], bag[i]]; }
      if (bag[0] === previous) [bag[0], bag[1]] = [bag[1], bag[0]];
    }
    previous = bag.shift();
    return previous === 'neutral' ? null : previous;
  }
  function resetInteraction() {
    scene.interaction = null; scene.workerStarts = null; scene.disturbance = null;
    scene.revealCenter = {x:0,z:0}; scene.revealDepth = 1.8; scene.pressDepth = 0; scene.routeResults = [];
    scene.interactionSerial = (scene.interactionSerial || 0) + 1;
  }
  function begin(themeId, reduced = false) {
    // The opening scene counts as the first item in the shuffled pass.
    if (revision === 0) {
      const initialKey = themeId || 'neutral';
      bag = ['neutral', ...themeIds].filter(id => id !== initialKey);
      for (let i = bag.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [bag[i], bag[j]] = [bag[j], bag[i]]; }
      previous = initialKey;
    }
    const angle = random() * Math.PI * 2;
    scene.themeId = themeId;
    scene.atmosphereIndex = null;
    scene.duration = 7;
    scene.elapsed = reduced ? scene.duration : 0;
    scene.variant = { start: { x: Math.cos(angle) * 3.2, z: Math.sin(angle) * 3.2 },
      goal: { x: (random() - 0.5) * 0.8, z: (random() - 0.5) * 0.8 },
      shift: { x: (random() - 0.5) * 1.2, z: (random() - 0.5) * 1.2 },
      phase: random() * Math.PI * 2, noise: 0.015 + random() * 0.01 };
    if (themeId === 'dependable') {
      scene.variant.start = { x: -2.4, z: -2.4 };
      scene.variant.goal = { x: 1.1 + random() * 0.3, z: 1.1 + random() * 0.3 };
      scene.variant.shift = { x: 0, z: 0 };
    }
    if (themeId === 'decisions') {
      scene.variant.goalU = 2.4 + random() * 0.4;
      const point = u => { const v = 0.6 * Math.sin(u * 0.7 + scene.variant.phase); return { x: (u + v) / Math.SQRT2, z: (u - v) / Math.SQRT2 }; };
      scene.variant.start = point(-3.5);
      scene.variant.goal = point(scene.variant.goalU);
      scene.variant.shift = { x: 0, z: 0 };
    }
    resetInteraction();
    scene.endsPass = bag.length === 0;
    scene.passDone = reduced || !scene.endsPass;
    history.splice(historyIndex + 1);
    history.push({ themeId, duration: scene.duration, variant: structuredClone(scene.variant), endsPass: scene.endsPass });
    historyIndex = history.length - 1;
    revision++;
  }
  function step(direction, reduced = false) {
    scene.automatic = true;
    const index = historyIndex + (direction < 0 ? -1 : 1);
    if (index < 0) return;
    if (index >= history.length) { begin(nextThemeId(), reduced); return; }
    historyIndex = index;
    const saved = history[index];
    scene.themeId = saved.themeId;
    scene.atmosphereIndex = saved.atmosphereIndex;
    scene.duration = saved.duration;
    scene.variant = structuredClone(saved.variant);
    scene.endsPass = saved.endsPass;
    scene.elapsed = reduced ? scene.duration : 0;
    resetInteraction();
    scene.passDone = reduced || !scene.endsPass;
    revision++;
  }
  function goal(source = scene) {
    const morph = smooth((source.elapsed - 2) / 6), v = source.variant;
    return v ? { x: v.goal.x + v.shift.x * morph, z: v.goal.z + v.shift.z * morph } : { x: 0, z: 0 };
  }
  function disturbedHeight(x,z,height,source) {
    const bump = source.disturbance;
    return bump ? height + bump.strength * Math.exp(-((x-bump.x)**2+(z-bump.z)**2)/(bump.radius**2)) : height;
  }
  function channelBasis(source = scene) {
    const start=source.variant.start,target=goal(source),dx=target.x-start.x,dz=target.z-start.z;
    const length=Math.max(0.5,Math.hypot(dx,dz));
    return {start,length,ux:dx/length,uz:dz/length};
  }
  function channelOffset(u,length) { return 0.5*Math.sin(Math.PI*u/length)*Math.sin(scene.variant.phase+u*0.45); }
  function terrainHeight(x, z, base, ripple, source = scene) {
    if (!source.themeId || !source.variant) return base;
    if (source.themeId === 'analysis') {
      const reveal = smooth((source.elapsed - 2) / 6);
      const center=source.revealCenter;
      return base - 1.8*reveal*Math.exp(-(x*x+z*z)/18) -
        source.pressDepth*Math.exp(-((x-center.x)**2+(z-center.z)**2)/8);
    }
    const target = goal(source), v = source.variant;
    const dx = x - target.x, dz = z - target.z;
    let bowl = (source.themeId === "dependable" ? 0.1 : 0.16) * (dx * dx + dz * dz) - 0.8 +
      v.noise * Math.sin(x * 0.6 + v.phase) * Math.cos(z * 0.6 - v.phase);
    if (source.themeId === 'decisions') {
      const path=channelBasis(source),dx=x-path.start.x,dz=z-path.start.z;
      const u=dx*path.ux+dz*path.uz,v=-dx*path.uz+dz*path.ux;
      bowl=0.24*(v-channelOffset(u,path.length))**2+0.035*(u-path.length)**2-0.8;
    }
    const blend = source.themeId === 'decisions' ? smooth((source.elapsed - 2) / 6) : smooth(source.elapsed / 2);
    const influence = smooth((10 - Math.hypot(x, z)) / 3) * blend;
    return disturbedHeight(x,z,base + (Math.max(-1.8, Math.min(2, bowl)) - (base - ripple)) * influence,source);
  }
  const summaries = {
    depth: 'Build engines that different models, applications, and hardware can use.',
    agents: 'Run AI models using storage and computing power shared across participating computers.',
    analysis: 'Compress text, forecast events, and pinpoint where AI models produce different answers.',
    dependable: 'Trace answers to documents, repeat model runs, and check GPU calculations for errors.',
    decisions: 'Simulate cities, supply chains, and other systems to see what changes when you intervene.',
  };
  function workers() {
    if (scene.themeId !== 'agents') return [];
    const progress = smooth((scene.elapsed - 2) / 7), target = goal();
    return Array.from({ length: 4 }, (_, index) => {
      const angle = scene.variant.phase + index * Math.PI / 2;
      const radius = 4.2 * (1 - progress) + 0.8 * progress;
      const end={x:target.x+Math.cos(angle)*0.8,z:target.z+Math.sin(angle)*0.8};
      const start=scene.workerStarts?.[index];
      return start ? {x:start.x+(end.x-start.x)*progress,z:start.z+(end.z-start.z)*progress} :
        { x: target.x + Math.cos(angle) * radius, z: target.z + Math.sin(angle) * radius };
    });
  }
  function routes() {
    if (scene.themeId !== 'dependable') return [];
    const start = scene.variant.start, target = goal();
    return [
      [start, { x: (start.x + target.x) / 2, z: (start.z + target.z) / 2 }, target],
      [start, { x: start.x * 1.7, z: target.z + 1.2 }, target],
      [start, { x: 0, z: -1.5 }, { x: 0.1, z: -1 }],
    ];
  }
  function channel() {
    if (scene.themeId !== 'decisions') return [];
    const path=channelBasis();
    return Array.from({length:40},(_,i)=>{
      const u=path.length*i/39,v=channelOffset(u,path.length);
      return {x:path.start.x+path.ux*u-path.uz*v,z:path.start.z+path.uz*u+path.ux*v};
    });
  }
  function interact(point, context = {}) {
    if (!scene.themeId) return false;
    const limit=v=>Math.max(-4.5,Math.min(4.5,v));
    const target={x:limit(point.x),z:limit(point.z)};
    const previousWorkers=workers();
    scene.interaction={point:target,type:scene.themeId};
    if(scene.themeId==='depth'){
      scene.disturbance={...target,strength:1.4,radius:1.3};
      scene.variant.goal={x:target.x*0.25,z:target.z*0.25};scene.variant.shift={x:0,z:0};
    }else if(scene.themeId==='agents'){
      scene.workerStarts=previousWorkers;scene.variant.goal=target;scene.variant.shift={x:0,z:0};
    }else if(scene.themeId==='analysis'){
      scene.revealCenter=target;scene.pressDepth=Math.min(2.4,scene.pressDepth+0.8);scene.revealDepth=1.8+scene.pressDepth;
    }else if(scene.themeId==='dependable'){
      let closest=null,distance=Infinity;
      for(const route of (Number.isInteger(context.routeIndex)?[routes()[context.routeIndex]]:routes()))for(let segment=1;segment<route.length;segment++){
        const a=route[segment-1],b=route[segment],dx=b.x-a.x,dz=b.z-a.z;
        const t=Math.max(0,Math.min(1,((target.x-a.x)*dx+(target.z-a.z)*dz)/(dx*dx+dz*dz||1)));
        const candidate={x:a.x+dx*t,z:a.z+dz*t},d=Math.hypot(candidate.x-target.x,candidate.z-target.z);
        if(d<distance){distance=d;closest=candidate;}
      }
      scene.disturbance={...closest,strength:1.8,radius:0.7};scene.interaction.point=closest;scene.interaction.routeIndex=context.routeIndex;
    }else if(scene.themeId==='decisions'){
      scene.variant.start=context.marble?{...context.marble}:{...scene.variant.start};
      if(Math.hypot(target.x-scene.variant.start.x,target.z-scene.variant.start.z)<0.7)target.x=limit(target.x+1);
      scene.variant.goal=target;scene.variant.shift={x:0,z:0};
    }
    scene.elapsed=context.reduced?scene.duration:scene.themeId==='dependable'?scene.duration-1:scene.themeId==='analysis'?Math.max(2,scene.elapsed):2;
    scene.interactionSerial++;
    return true;
  }
  return { scene, nextThemeId, begin, step, goal, interact,
    captureTerrain() { const source = structuredClone(scene); return (x,z,base,ripple) => terrainHeight(x,z,base,ripple,source); },
    rememberAtmosphere(index) { scene.atmosphereIndex = index; history[historyIndex].atmosphereIndex = index; }, terrainHeight, workers, routes, channel, sceneRandom: random,
    explanation(passing = false) { return passing ? 'Pass complete. Change viewpoint.' : summaries[scene.themeId] || 'Explore the shared foundation.'; },
    get canGoBack() { return historyIndex > 0; },
    update(dt, blocked = false) { scene.clockBlocked = blocked; if (!scene.paused && !blocked) scene.elapsed = Math.min(scene.duration, scene.elapsed + dt); },
    get motionReady() { return scene.themeId !== 'decisions' || scene.elapsed >= scene.duration - 1; },
    get revision() { return revision; },
    get complete() { return scene.elapsed >= scene.duration; },
    get fieldKey() { return scene.themeId ? revision + ':' + scene.interactionSerial + ':' + scene.elapsed.toFixed(3) : revision; },
    get phase() { return !scene.themeId ? 'landscape' : scene.themeId === 'depth' ? scene.elapsed < 2 ? 'beginning' : scene.elapsed < 8 ? 'adapt' : scene.elapsed < 15 ? 'result' : 'hold' : scene.elapsed < 2 ? 'beginning' : scene.elapsed < scene.duration - 7 ? 'action' : scene.elapsed < scene.duration - 4 ? 'result' : 'hold'; },
  };
}
