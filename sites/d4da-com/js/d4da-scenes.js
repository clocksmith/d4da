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
  const scene = { seed, themeId: null, elapsed: 0, duration: 3.6, paused: false, passDone: false, variant: null };
  function nextThemeId() {
    if (!bag.length) {
      bag = ['neutral', ...themeIds];
      for (let i = bag.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [bag[i], bag[j]] = [bag[j], bag[i]]; }
      if (bag[0] === previous) [bag[0], bag[1]] = [bag[1], bag[0]];
    }
    previous = bag.shift();
    return previous === 'neutral' ? null : previous;
  }
  function begin(themeId, reduced = false) {
    // Consume the initial depth scene from the first shuffled bag as well.
    if (revision === 0 && themeId === 'depth') { nextThemeId(); bag = ['neutral', ...themeIds].filter(id => id !== 'depth'); for (let i = bag.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [bag[i], bag[j]] = [bag[j], bag[i]]; } previous = 'depth'; }
    const angle = random() * Math.PI * 2;
    scene.themeId = themeId;
    scene.duration = themeId === 'depth' ? 19 : themeId === 'agents' ? 16 : themeId ? 8 : 3.6;
    scene.elapsed = reduced ? scene.duration : 0;
    scene.variant = { start: { x: Math.cos(angle) * 3.2, z: Math.sin(angle) * 3.2 },
      goal: { x: (random() - 0.5) * 0.8, z: (random() - 0.5) * 0.8 },
      shift: { x: (random() - 0.5) * 1.2, z: (random() - 0.5) * 1.2 },
      phase: random() * Math.PI * 2, noise: 0.015 + random() * 0.01 };
    scene.endsPass = bag.length === 0;
    scene.passDone = reduced || !scene.endsPass;
    revision++;
  }
  function goal() {
    const morph = smooth((scene.elapsed - 2) / 6), v = scene.variant;
    return v ? { x: v.goal.x + v.shift.x * morph, z: v.goal.z + v.shift.z * morph } : { x: 0, z: 0 };
  }
  function terrainHeight(x, z, base, ripple) {
    if (!['depth', 'agents'].includes(scene.themeId) || !scene.variant) return base;
    const target = goal(), v = scene.variant;
    const dx = x - target.x, dz = z - target.z;
    const bowl = 0.16 * (dx * dx + dz * dz) - 0.8 +
      v.noise * Math.sin(x * 0.6 + v.phase) * Math.cos(z * 0.6 - v.phase);
    const influence = smooth((10 - Math.hypot(x, z)) / 3) * smooth(scene.elapsed / 2);
    return base + (Math.max(-1.8, Math.min(2, bowl)) - (base - ripple)) * influence;
  }
  const stageCopy = {
    beginning: 'Doppler, Fawn, Reploid, and Simulatte share foundations; one marble begins its descent.',
    adapt: 'The terrain shifts; one shared foundation adapts without replacing the marble or its rules.',
    result: 'The same marble follows the new minimum, making adaptability visible across the highlighted projects.',
    hold: 'The marble settles; we qualify specific behavior before extending the shared foundation.',
    pass: 'The wormhole ends this sequence; the inverted view begins another pass over the same objective.',
  };
  const coordinatedCopy = {
    beginning: 'Each marble represents a participating computer; Reploid coordinates capacity and Doppler executes inference.',
    action: 'Separate marbles move toward one shared task, illustrating coordinated capacity rather than separate conversations.',
    result: 'The workers converge on one result while remaining visibly distinct, making shared execution concrete.',
    hold: 'Coordinated contributions support one inference task; the highlighted projects own different parts of that process.',
  };
  function workers() {
    if (scene.themeId !== 'agents') return [];
    const progress = smooth((scene.elapsed - 2) / 7), target = goal();
    return Array.from({ length: 4 }, (_, index) => {
      const angle = scene.variant.phase + index * Math.PI / 2;
      const radius = 4.2 * (1 - progress) + 0.8 * progress;
      return { x: target.x + Math.cos(angle) * radius, z: target.z + Math.sin(angle) * radius };
    });
  }
  const landscapeCopy = {
    agents: 'Participating computers contribute inference capacity; Reploid coordinates it, while Doppler executes models.',
    analysis: 'Data, Gamma, Model study, and SAME-R compare evidence across different questions and models.',
    dependable: 'Valera, SAME-R, GPU proofs, and Model study emphasize review, comparison, and verification.',
    decisions: 'Simulatte, Data, Valera, and m3t4.ai turn scenarios and evidence into interactive decisions.',
    neutral: 'We build software on shared foundations, then judge each project by demonstrated behavior.',
  };
  return { scene, nextThemeId, begin, goal, terrainHeight, workers, sceneRandom: random,
    explanation(passing = false) { return passing ? stageCopy.pass : scene.themeId === 'depth' ? stageCopy[this.phase] : scene.themeId === 'agents' ? coordinatedCopy[this.phase] : landscapeCopy[scene.themeId || 'neutral']; },
    update(dt, blocked = false) { if (!scene.paused && !blocked) scene.elapsed = Math.min(scene.duration, scene.elapsed + dt); },
    get revision() { return revision; },
    get complete() { return scene.elapsed >= scene.duration; },
    get fieldKey() { return ['depth', 'agents'].includes(scene.themeId) ? revision + ':' + scene.elapsed.toFixed(3) : revision; },
    get phase() { return scene.themeId === 'agents' ? scene.elapsed < 2 ? 'beginning' : scene.elapsed < 9 ? 'action' : scene.elapsed < 12 ? 'result' : 'hold' : scene.themeId !== 'depth' ? 'landscape' : scene.elapsed < 2 ? 'beginning' : scene.elapsed < 8 ? 'adapt' : scene.elapsed < 15 ? 'result' : 'hold'; },
  };
}
