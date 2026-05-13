import { isObj } from "../util/helpers.js";

function isNonEmptyString(x) {
  return typeof x === "string" && x.length > 0;
}

export function validatePrimitiveManifest(manifest) {
  const errors = [];
  const m = manifest;

  if (!isObj(m)) {
    return { ok: false, errors: ["manifest must be an object"] };
  }
  if (!isNonEmptyString(m.primitiveId) || m.primitiveId.length < 3) {
    errors.push("primitiveId must be a string length>=3");
  }
  if (!isNonEmptyString(m.version)) errors.push("version must be a string");

  if (!isObj(m.bundle)) errors.push("bundle must be an object");
  else {
    if (!isObj(m.bundle.bundleHash)) errors.push("bundle.bundleHash must be an object");
    else {
      if (m.bundle.bundleHash.alg !== "sha256") errors.push("bundle.bundleHash.alg must be 'sha256'");
      if (!isNonEmptyString(m.bundle.bundleHash.hex) || m.bundle.bundleHash.hex.length < 32) {
        errors.push("bundle.bundleHash.hex must be a hex string length>=32");
      }
    }
    if (!isNonEmptyString(m.bundle.entry)) errors.push("bundle.entry must be a string");
  }

  if (!isObj(m.params) || !isObj(m.params.schema)) errors.push("params.schema must be an object (JSON Schema fragment)");

  return { ok: errors.length === 0, errors };
}
