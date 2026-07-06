import { compileNode } from './compilers.js';

export function compileToSpec(cg) {
  const spec = {
    version: 2,
    style: cg.intentText,
    sky: null,
    ambient: null,
    light: null,
    fog: null,
    materials: {},
    ground: null,
    meshes: [],
    scatters: [],
    camera: null,
    solver: {
      physics: {
        integrator: 'rk4_v1',
        gravity: [0, -9.81, 0],
        timeStep: 1 / 60,
      },
      constraints: [],
      probes: [],
    }
  };
  for (const node of cg.nodes) compileNode(node, spec);
  return spec;
}
