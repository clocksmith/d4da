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
    if (revision === 0 && themeId) { nextThemeId(); bag = ['neutral', ...themeIds].filter(id => id !== themeId); for (let i = bag.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [bag[i], bag[j]] = [bag[j], bag[i]]; } previous = themeId; }
    const angle = random() * Math.PI * 2;
    scene.themeId = themeId;
    scene.duration = ['depth', 'decisions'].includes(themeId) ? 19 : themeId ? 16 : 3.6;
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
    scene.endsPass = bag.length === 0;
    scene.passDone = reduced || !scene.endsPass;
    revision++;
  }
  function goal() {
    const morph = smooth((scene.elapsed - 2) / 6), v = scene.variant;
    return v ? { x: v.goal.x + v.shift.x * morph, z: v.goal.z + v.shift.z * morph } : { x: 0, z: 0 };
  }
  function terrainHeight(x, z, base, ripple) {
    if (!scene.themeId || !scene.variant) return base;
    if (scene.themeId === 'analysis') {
      const reveal = smooth((scene.elapsed - 2) / 6);
      return base - 1.8 * reveal * Math.exp(-(x * x + z * z) / 18);
    }
    const target = goal(), v = scene.variant;
    const dx = x - target.x, dz = z - target.z;
    let bowl = (scene.themeId === "dependable" ? 0.1 : 0.16) * (dx * dx + dz * dz) - 0.8 +
      v.noise * Math.sin(x * 0.6 + v.phase) * Math.cos(z * 0.6 - v.phase);
    if (scene.themeId === 'decisions') {
      const u = (x + z) / Math.SQRT2, v = (x - z) / Math.SQRT2;
      const center = 0.6 * Math.sin(u * 0.7 + scene.variant.phase);
      bowl = 0.24 * (v - center) ** 2 + 0.035 * (u - scene.variant.goalU) ** 2 - 0.8;
    }
    const blend = scene.themeId === 'decisions' ? smooth((scene.elapsed - 2) / 6) : smooth(scene.elapsed / 2);
    const influence = smooth((10 - Math.hypot(x, z)) / 3) * blend;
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
  const stagedCopy = {
    analysis: {
      beginning: 'A hidden evidence graph sits beneath the mesh; the highlighted projects investigate relationships.',
      action: 'The mesh lowers to reveal connected evidence, making previously concealed relationships available for comparison.',
      result: 'Data, Gamma, Model study, and SAME-R compare the structure that the lowered mesh reveals.',
      hold: 'The exposed relationships remain visible; evidence can be inspected without depending on the animation.',
    },
    dependable: {
      beginning: 'Three routes propose different ways forward; Valera, SAME-R, GPU proofs, and Model study inspect them.',
      action: 'Each route is checked for downhill progress and arrival; rejected candidates stay visibly marked.',
      result: 'A route earns a check through downhill progress and arrival; failed alternatives retain visible marks.',
      hold: 'The route checks remain visible, so accepted and rejected candidates can be compared directly.',
    },
    decisions: {
      beginning: 'A marble starts above its goal; Simulatte, Data, Valera, and m3t4.ai connect evidence with action.',
      action: 'The mesh carves a channel, letting the marble descend through an explicit decision path.',
      result: 'The marble follows the carved channel toward its goal, connecting evidence to a visible outcome.',
      hold: 'The channel and outcome remain visible, so the route can be inspected before continuing.',
    },
  };
  function routes() {
    if (scene.themeId !== 'dependable') return [];
    const start = scene.variant.start, target = goal();
    return [
      [start, { x: (start.x + target.x) / 2, z: (start.z + target.z) / 2 }, target],
      [start, { x: start.x * 1.7, z: start.z * 1.7 }, target],
      [start, { x: 0, z: -1.5 }, { x: 0.1, z: -1 }],
    ];
  }
  function channel() {
    if (scene.themeId !== 'decisions') return [];
    return Array.from({ length: 40 }, (_, i) => {
      const u = -3.5 + (scene.variant.goalU + 3.5) * i / 39;
      const v = 0.6 * Math.sin(u * 0.7 + scene.variant.phase);
      return { x: (u + v) / Math.SQRT2, z: (u - v) / Math.SQRT2 };
    });
  }
  const landscapeCopy = {
    agents: 'Participating computers contribute inference capacity; Reploid coordinates it, while Doppler executes models.',
    analysis: 'Data, Gamma, Model study, and SAME-R compare evidence across different questions and models.',
    dependable: 'Valera, SAME-R, GPU proofs, and Model study emphasize review, comparison, and verification.',
    decisions: 'Simulatte, Data, Valera, and m3t4.ai turn scenarios and evidence into interactive decisions.',
    neutral: 'We build software on shared foundations, then judge each project by demonstrated behavior.',
  };
  return { scene, nextThemeId, begin, goal, terrainHeight, workers, routes, channel, sceneRandom: random,
    explanation(passing = false) { return passing ? stageCopy.pass : scene.themeId === 'depth' ? stageCopy[this.phase] : scene.themeId === 'agents' ? coordinatedCopy[this.phase] : stagedCopy[scene.themeId]?.[this.phase] || landscapeCopy[scene.themeId || 'neutral']; },
    update(dt, blocked = false) { if (!scene.paused && !blocked) scene.elapsed = Math.min(scene.duration, scene.elapsed + dt); },
    get revision() { return revision; },
    get complete() { return scene.elapsed >= scene.duration; },
    get fieldKey() { return scene.themeId ? revision + ':' + scene.elapsed.toFixed(3) : revision; },
    get phase() { return !scene.themeId ? 'landscape' : scene.themeId === 'depth' ? scene.elapsed < 2 ? 'beginning' : scene.elapsed < 8 ? 'adapt' : scene.elapsed < 15 ? 'result' : 'hold' : scene.elapsed < 2 ? 'beginning' : scene.elapsed < scene.duration - 7 ? 'action' : scene.elapsed < scene.duration - 4 ? 'result' : 'hold'; },
  };
}
