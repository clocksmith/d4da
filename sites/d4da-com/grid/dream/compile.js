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
  };
  for (const node of cg.nodes) compileNode(node, spec);
  return spec;
}
