import { isObj, cloneJSON as deepCloneJSON } from "../util/helpers.js";

function setByPath(target, path, value) {
  const parts = String(path || "")
    .split(".")
    .map((p) => p.trim())
    .filter(Boolean);
  if (!parts.length) throw new Error("setByPath: path is empty");

  let node = target;
  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts[i];
    if (!isObj(node[key])) node[key] = {};
    node = node[key];
  }
  node[parts[parts.length - 1]] = value;
}

function findEffectRequestById(cg, effectId) {
  const nodes = Array.isArray(cg?.nodes) ? cg.nodes : [];
  for (const node of nodes) {
    const reqs = Array.isArray(node?.params?.effectRequests) ? node.params.effectRequests : [];
    for (const req of reqs) {
      if (req?.effectId === effectId) return req;
    }
  }
  return null;
}

export function applyRejectPatchToCG(goldenCG, rejectRecord) {
  if (!isObj(goldenCG)) throw new Error("applyRejectPatchToCG: goldenCG required");
  if (!isObj(rejectRecord)) throw new Error("applyRejectPatchToCG: rejectRecord required");

  const patch = isObj(rejectRecord?.badCgPatch) ? rejectRecord.badCgPatch : rejectRecord;

  const targetEffectId = String(patch?.targetEffectId || "");
  if (!targetEffectId) throw new Error("applyRejectPatchToCG: badCgPatch.targetEffectId required");

  const setPatch = patch?.set;
  if (!isObj(setPatch)) throw new Error("applyRejectPatchToCG: badCgPatch.set object required");

  const cg = deepCloneJSON(goldenCG);
  const req = findEffectRequestById(cg, targetEffectId);
  if (!req) {
    throw new Error(`applyRejectPatchToCG: effectId not found in CG: ${targetEffectId}`);
  }

  for (const [path, value] of Object.entries(setPatch)) {
    setByPath(req, path, value);
  }

  return cg;
}
