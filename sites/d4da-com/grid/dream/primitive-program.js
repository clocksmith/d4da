import { fnv1a32 } from './semantic-features.js';
import { PRIMITIVE_CAPABILITY_REGISTRY_VERSION } from './primitive-capabilities.js';

export const PRIMITIVE_PROGRAM_VERSION = 'grid.primitive-program.v1';

const MATERIALS = {
  neutral: [0.58, 0.58, 0.56],
  warmWood: [0.42, 0.24, 0.12],
  stone: [0.52, 0.5, 0.47],
  metal: [0.42, 0.44, 0.48],
  glass: [0.55, 0.78, 0.92],
  dark: [0.08, 0.08, 0.09],
  creature: [0.34, 0.28, 0.22],
  plant: [0.16, 0.46, 0.18],
  glow: [0.3, 0.9, 1.0],
};

export function attachPrimitivePrograms(objects, contract = null) {
  for (const obj of objects || []) {
    if (obj.primitiveProgram) {
      enrichPrimitiveProgram(obj.primitiveProgram, obj, contract);
      continue;
    }
    if (!shouldAttachProgram(obj)) continue;
    obj.primitiveProgram = buildPrimitiveProgramForObject(obj, { contract });
  }
}

export function buildPrimitiveProgramForObject(obj, { contract = null } = {}) {
  const phrase = String(obj?.phrase || obj?.label || obj?.kind || 'object').toLowerCase();
  const assembly = obj?.assembly || 'prop';
  const hash = fnv1a32(`${assembly}:${phrase}`);
  const material = materialPlan(obj, phrase, assembly);
  const program = {
    version: 1,
    programVersion: PRIMITIVE_PROGRAM_VERSION,
    source: 'dynamic_primitive_program',
    capabilityRegistryVersion: PRIMITIVE_CAPABILITY_REGISTRY_VERSION,
    objectKind: obj?.kind || 'object',
    assembly,
    phrase,
    blueprintId: obj?.conceptNode?.blueprintId || null,
    force: shouldForcePrimitiveProgram(obj),
    shapeKey: `pp_${hash.toString(16).padStart(8, '0')}`,
    materials: material,
    parts: [],
    provenance: {
      contractShapeKey: contract?.shapeKey || null,
      tokenHash: hash >>> 0,
      semanticObjectId: obj?.semanticObjectId || null,
    },
  };

  if (isInstrument(phrase)) addInstrument(program, hash);
  else if (isSkeleton(phrase)) addSkeletonProgram(program);
  else if (isFootwear(phrase)) addFootwearProgram(program);
  else if (isFood(phrase)) addFoodProgram(program, hash);
  else if (assembly === 'prop') addAbstractProp(program, hash);
  else if (assembly === 'machine') addMachineProgram(program, hash);
  else if (assembly === 'creature') addCreatureProgram(program, hash);
  else if (assembly === 'vehicle' || assembly === 'ship') addVehicleProgram(program, hash, assembly);
  else if (assembly === 'tower') addTowerProgram(program, hash, phrase);
  else if (assembly === 'gate') addGateProgram(program, hash);
  else if (assembly === 'plant' || assembly === 'tree') addPlantProgram(program, hash, assembly);
  else addAbstractProp(program, hash);

  if (hasModifier(obj, 'glowing') || /\bneon|glowing|luminous|lit\b/.test(phrase)) {
    program.parts.push(part('sphere', 'emissive', [0, 1.65, 0], { radius: 0.16 + ((hash >>> 5) % 5) * 0.025 }));
  }
  enrichPrimitiveProgram(program, obj, contract);
  return program;
}

function shouldAttachProgram(obj) {
  if (!obj) return false;
  return true;
}

function shouldForcePrimitiveProgram(obj) {
  if (!obj) return false;
  if (obj.sourceConcept?.startsWith('open_object')) return true;
  return false;
}

function enrichPrimitiveProgram(program, obj, contract) {
  if (!program || !obj) return;
  program.capabilityRegistryVersion = PRIMITIVE_CAPABILITY_REGISTRY_VERSION;
  program.blueprintId = obj.conceptNode?.blueprintId || program.blueprintId || null;
  program.force = program.force || shouldForcePrimitiveProgram(obj);
  program.semanticParts = {
    required: obj.conceptNode?.requiredParts || [],
    optional: obj.conceptNode?.optionalParts || [],
    capabilityCoverage: obj.conceptNode?.capabilityCoverage || null,
  };
  program.provenance = {
    ...(program.provenance || {}),
    contractShapeKey: contract?.shapeKey || program.provenance?.contractShapeKey || null,
    semanticObjectId: obj.semanticObjectId || program.provenance?.semanticObjectId || null,
  };
}

function materialPlan(obj, phrase, assembly) {
  const body = colorFromObject(obj)
    || (hasModifier(obj, 'wooden') ? MATERIALS.warmWood
      : hasModifier(obj, 'stone') ? MATERIALS.stone
        : hasModifier(obj, 'metal') ? MATERIALS.metal
          : hasModifier(obj, 'glass') ? MATERIALS.glass
            : assembly === 'creature' ? MATERIALS.creature
              : assembly === 'plant' || assembly === 'tree' ? MATERIALS.plant
                : MATERIALS.neutral);
  return {
    body: material('body', body, { roughness: 0.72, metallic: hasModifier(obj, 'metal') ? 0.55 : 0.05, transmission: hasModifier(obj, 'glass') ? 0.35 : 0 }),
    secondary: material('secondary', assembly === 'creature' ? [0.18, 0.14, 0.1] : tint(body, 0.74), { roughness: 0.82 }),
    dark: material('dark', MATERIALS.dark, { roughness: 0.68, metallic: /\bmetal|machine|vehicle|turbine|robot\b/.test(phrase) ? 0.65 : 0.1 }),
    glass: material('glass', MATERIALS.glass, { roughness: 0.08, transmission: 0.45, clearcoat: 0.55 }),
    emissive: material('emissive', MATERIALS.glow, { roughness: 0.18, emissiveStrength: 2.4, fogStrength: 0.3 }),
  };
}

function material(role, baseColor, opts = {}) {
  return { role, baseColor, ...opts };
}

function addAbstractProp(program, hash) {
  const form = hash % 5;
  if (form === 0) {
    program.parts.push(part('box', 'body', [0, 0.72, 0], { size: [1.2, 1.35, 0.8] }));
    program.parts.push(part('torus', 'secondary', [0, 1.48, 0], { majorRadius: 0.48, minorRadius: 0.06, rotation: [Math.PI / 2, 0, 0] }));
  } else if (form === 1) {
    program.parts.push(part('cylinder', 'body', [0, 0.75, 0], { radius: 0.42, height: 1.5, radialSegments: 16 }));
    program.parts.push(part('sphere', 'secondary', [0, 1.62, 0], { radius: 0.34 }));
  } else if (form === 2) {
    program.parts.push(part('capsule', 'body', [0, 0.82, 0], { radius: 0.28, length: 1.8, rotation: [0, 0, Math.PI / 2] }));
    program.parts.push(part('box', 'dark', [0.0, 1.18, 0.42], { size: [1.2, 0.12, 0.12] }));
  } else if (form === 3) {
    program.parts.push(part('cone', 'body', [0, 0.78, 0], { radius: 0.65, height: 1.55, radialSegments: 5 }));
    program.parts.push(part('cylinder', 'secondary', [0, 1.7, 0], { radius: 0.12, height: 0.7, radialSegments: 8 }));
  } else {
    program.parts.push(part('sphere', 'body', [0, 0.85, 0], { radius: 0.72, scale: [1.0, 0.9, 0.78] }));
    program.parts.push(part('box', 'secondary', [0, 0.18, 0], { size: [1.5, 0.22, 1.0] }));
  }
}

function addInstrument(program, hash) {
  const isStringed = /\b(violin|guitar|cello|bass|harp|mandolin|lute)\b/.test(program.phrase);
  const isKeyboard = /\b(piano|keyboard|synthesizer)\b/.test(program.phrase);
  if (isKeyboard) {
    program.parts.push(part('box', 'body', [0, 0.8, 0], { size: [2.4, 0.55, 1.0] }));
    program.parts.push(part('box', 'dark', [0, 1.1, 0.52], { size: [2.2, 0.08, 0.18] }));
    return;
  }
  if (isStringed) {
    program.parts.push(part('capsule', 'body', [0, 0.78, 0], { radius: 0.34, length: 1.55, rotation: [0, Math.PI / 2, Math.PI / 2] }));
    program.parts.push(part('cylinder', 'secondary', [0.95, 0.82, 0], { radius: 0.06, height: 1.35, radialSegments: 8, rotation: [0, 0, Math.PI / 2] }));
    program.parts.push(part('box', 'dark', [0.1, 0.98, 0.0], { size: [1.6, 0.045, 0.08] }));
    program.parts.push(part('box', 'dark', [0.1, 0.66, 0.0], { size: [1.6, 0.045, 0.08] }));
    return;
  }
  program.parts.push(part('cylinder', 'body', [0, 0.8, 0], { radius: 0.18, height: 2.2, radialSegments: 12, rotation: [0, 0, Math.PI / 2] }));
  program.parts.push(part('sphere', 'secondary', [-1.1, 0.8, 0], { radius: 0.28 }));
}

function addSkeletonProgram(program) {
  program.parts.push(part('cylinder', 'secondary', [0, 0.9, 0], { radius: 0.06, height: 1.7, radialSegments: 8 }));
  program.parts.push(part('sphere', 'body', [0.9, 1.15, 0], { radius: 0.34, scale: [1.25, 0.55, 0.7] }));
  for (let i = 0; i < 5; i++) {
    program.parts.push(part('cylinder', 'body', [-0.45 + i * 0.22, 0.95, 0], { radius: 0.025, height: 1.25, radialSegments: 5, rotation: [Math.PI / 2, 0, 0] }));
  }
  program.parts.push(part('sphere', 'body', [-1.05, 1.1, 0], { radius: 0.2 }));
  program.parts.push(part('cylinder', 'body', [-1.45, 0.62, 0], { radius: 0.035, height: 0.95, radialSegments: 6, rotation: [0, 0, Math.PI / 2] }));
  program.parts.push(part('cylinder', 'body', [1.45, 0.62, 0], { radius: 0.035, height: 0.95, radialSegments: 6, rotation: [0, 0, Math.PI / 2] }));
}

function addFootwearProgram(program) {
  program.parts.push(part('capsule', 'body', [0, 0.35, 0], { radius: 0.24, length: 1.8, rotation: [0, Math.PI / 2, 0] }));
  program.parts.push(part('box', 'secondary', [-0.25, 0.55, 0], { size: [0.8, 0.32, 0.58] }));
  program.parts.push(part('box', 'dark', [0.1, 0.16, 0], { size: [1.9, 0.12, 0.68] }));
}

function addFoodProgram(program, hash) {
  program.parts.push(part('cylinder', 'secondary', [0, 0.13, 0], { radius: 0.72, height: 0.12, radialSegments: 28 }));
  const count = 4 + (hash % 3);
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    program.parts.push(part('sphere', i % 2 ? 'body' : 'emissive', [Math.cos(a) * 0.28, 0.34, Math.sin(a) * 0.22], { radius: 0.15 }));
  }
}

function addMachineProgram(program) {
  program.parts.push(part('box', 'body', [0, 0.95, 0], { size: [1.5, 1.35, 1.0] }));
  program.parts.push(part('cylinder', 'glass', [0, 1.18, 0.58], { radius: 0.32, height: 0.55, radialSegments: 18, rotation: [Math.PI / 2, 0, 0] }));
  program.parts.push(part('box', 'emissive', [0, 0.7, 0.62], { size: [0.82, 0.18, 0.08] }));
  for (const x of [-0.55, 0.55]) program.parts.push(part('cylinder', 'dark', [x, 0.18, 0], { radius: 0.06, height: 0.36, radialSegments: 8 }));
}

function addCreatureProgram(program) {
  program.parts.push(part('capsule', 'body', [0, 0.78, 0], { radius: 0.36, length: 1.8, rotation: [0, Math.PI / 2, 0] }));
  program.parts.push(part('sphere', 'body', [1.05, 1.02, 0], { radius: 0.28 }));
  for (const x of [-0.55, 0.55]) for (const z of [-0.24, 0.24]) {
    program.parts.push(part('cylinder', 'secondary', [x, 0.34, z], { radius: 0.055, height: 0.68, radialSegments: 6 }));
  }
  program.parts.push(part('sphere', 'emissive', [1.28, 1.08, 0.12], { radius: 0.045 }));
  program.parts.push(part('sphere', 'emissive', [1.28, 1.08, -0.12], { radius: 0.045 }));
}

function addVehicleProgram(program, hash, assembly) {
  if (assembly === 'ship') {
    program.parts.push(part('capsule', 'body', [0, 0.58, 0], { radius: 0.52, length: 3.4, rotation: [0, Math.PI / 2, 0] }));
    program.parts.push(part('cylinder', 'secondary', [0, 1.55, 0], { radius: 0.05, height: 1.8, radialSegments: 8 }));
    program.parts.push(part('plane', 'secondary', [0.15, 1.8, 0.12], { size: [1.2, 1.6], rotation: [0, Math.PI / 2, 0] }));
    return;
  }
  const flying = /\b(plane|aircraft|jet|helicopter|rocket|spaceship|airship|zeppelin|balloon)\b/.test(program.phrase);
  program.parts.push(part('capsule', 'body', [0, flying ? 1.35 : 0.75, 0], { radius: flying ? 0.42 : 0.38, length: flying ? 3.2 : 2.6, rotation: [0, Math.PI / 2, 0] }));
  if (flying) {
    program.parts.push(part('box', 'secondary', [0, 1.35, 0], { size: [1.4, 0.08, 2.6] }));
    program.parts.push(part('cone', 'dark', [1.85, 1.35, 0], { radius: 0.42, height: 0.7, rotation: [0, 0, -Math.PI / 2] }));
  } else {
    for (const x of [-0.8, 0.8]) for (const z of [-0.48, 0.48]) {
      program.parts.push(part('torus', 'dark', [x, 0.36, z], { majorRadius: 0.2, minorRadius: 0.06, rotation: [Math.PI / 2, 0, 0] }));
    }
  }
  if (hash % 3 === 0) program.parts.push(part('sphere', 'glass', [-0.45, 1.0, 0.0], { radius: 0.28, scale: [1.2, 0.7, 0.8] }));
}

function addTowerProgram(program, hash, phrase) {
  program.parts.push(part('cylinder', 'body', [0, 2.4, 0], { radiusTop: 0.52, radiusBottom: 0.88, height: 4.8, radialSegments: phrase.includes('obelisk') ? 4 : 14 }));
  program.parts.push(part('cone', 'secondary', [0, 5.15, 0], { radius: 0.72, height: 1.1, radialSegments: phrase.includes('obelisk') ? 4 : 14 }));
  if (hash % 2 === 0) program.parts.push(part('sphere', 'emissive', [0, 5.85, 0], { radius: 0.22 }));
}

function addGateProgram(program) {
  program.parts.push(part('box', 'body', [-0.9, 1.35, 0], { size: [0.28, 2.7, 0.28] }));
  program.parts.push(part('box', 'body', [0.9, 1.35, 0], { size: [0.28, 2.7, 0.28] }));
  program.parts.push(part('box', 'secondary', [0, 2.75, 0], { size: [2.3, 0.26, 0.3] }));
  program.parts.push(part('torus', 'secondary', [0, 1.48, 0.08], { majorRadius: 0.78, minorRadius: 0.045, rotation: [Math.PI / 2, 0, 0] }));
}

function addPlantProgram(program, hash, assembly) {
  if (assembly === 'tree') {
    program.parts.push(part('cylinder', 'secondary', [0, 1.25, 0], { radiusTop: 0.16, radiusBottom: 0.28, height: 2.5, radialSegments: 8 }));
    program.parts.push(part('sphere', 'body', [0, 3.0, 0], { radius: 1.05 + (hash % 4) * 0.08 }));
    return;
  }
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    program.parts.push(part('cylinder', 'body', [Math.cos(a) * 0.28, 0.48, Math.sin(a) * 0.28], { radius: 0.035, height: 0.9, radialSegments: 5 }));
    program.parts.push(part('sphere', 'secondary', [Math.cos(a) * 0.34, 1.0, Math.sin(a) * 0.34], { radius: 0.15 }));
  }
}

function part(kind, materialRole, position, opts = {}) {
  return { kind, materialRole, position, ...opts };
}

function isInstrument(phrase) {
  return /\b(violin|guitar|cello|bass|harp|mandolin|lute|flute|trumpet|saxophone|drum|piano|keyboard|synthesizer)\b/.test(phrase);
}

function isSkeleton(phrase) {
  return /\b(skeleton|bones|fossil|skull)\b/.test(phrase);
}

function isFootwear(phrase) {
  return /\b(shoe|boot|sneaker|sandal)\b/.test(phrase);
}

function isFood(phrase) {
  return /\b(sushi|cake|bread|pizza|fruit|apple|bowl|plate|meal|food)\b/.test(phrase);
}

function hasModifier(obj, mod) {
  return Array.isArray(obj?.modifiers) && obj.modifiers.includes(mod);
}

function colorFromObject(obj) {
  if (Array.isArray(obj?.color)) return obj.color;
  const map = {
    red: [0.9, 0.12, 0.1],
    blue: [0.2, 0.42, 0.95],
    green: [0.18, 0.62, 0.26],
    yellow: [0.95, 0.82, 0.18],
    gold: [0.95, 0.68, 0.18],
    golden: [0.95, 0.68, 0.18],
    silver: [0.78, 0.82, 0.86],
    black: [0.05, 0.05, 0.06],
    white: [0.92, 0.92, 0.9],
    purple: [0.52, 0.25, 0.86],
    lavender: [0.58, 0.46, 0.86],
    orange: [0.95, 0.48, 0.14],
    brass: [0.78, 0.55, 0.22],
  };
  return map[obj?.color] || null;
}

function tint(color, amount) {
  return color.map((v) => Math.max(0, Math.min(1, v * amount)));
}
