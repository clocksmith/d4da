import { isObj } from "../util/helpers.js";

// Validator for ComponentAbiExt. Additive layer on top of ComponentManifest.
//
// Phase 1 posture: ABI-ext is optional. Manifests without an `abiExt` field
// validate as before. When present, the block must conform to the schema
// encoded here. Phase 3 begins consuming fields (retrieval, compose). Phase 4
// enforces presence for new manifests.

const VALID_SEMANTIC_ROLES = new Set([
  "source.collect",
  "xform.extract",
  "xform.score",
  "planner.compose",
  "state.track",
  "action.handoff",
  "viewer.present",
  "editor.edit",
  "dashboard.panel",
  "primitive.layout",
  "primitive.text",
  "primitive.input",
  "primitive.display",
  "primitive.data",
  "primitive.feedback",
  "primitive.media"
]);

const VALID_AFFORDANCE_KINDS = new Set([
  "primary_action",
  "secondary_action",
  "confirmation_gate",
  "passive_display",
  "data_entry"
]);

const VALID_CONFIRMATION_LEVELS = new Set(["implicit", "preview", "explicit"]);
const VALID_ARCHETYPES = new Set([
  "planner", "feed", "viewer", "editor", "transactor",
  "decision_board", "dashboard", "wizard"
]);

function err(errors, path, message) {
  errors.push(`${path}: ${message}`);
}

function validateArrayOfStrings(value, path, errors) {
  if (!Array.isArray(value)) {
    err(errors, path, "must be an array of strings");
    return;
  }
  for (let i = 0; i < value.length; i++) {
    if (typeof value[i] !== "string" || !value[i]) {
      err(errors, `${path}[${i}]`, "must be a non-empty string");
    }
  }
}

function validateInteractionAffordance(value, path, errors) {
  if (!isObj(value)) return err(errors, path, "must be an object");
  if (typeof value.affordanceId !== "string" || !value.affordanceId) {
    err(errors, `${path}.affordanceId`, "required non-empty string");
  }
  if (!VALID_AFFORDANCE_KINDS.has(value.kind)) {
    err(errors, `${path}.kind`, `must be one of ${[...VALID_AFFORDANCE_KINDS].join(",")}`);
  }
  if (value.label != null && typeof value.label !== "string") {
    err(errors, `${path}.label`, "must be a string when present");
  }
}

function validateComposabilityTags(value, path, errors) {
  if (!isObj(value)) return err(errors, path, "required object");
  if (!Array.isArray(value.pairsWellWith)) err(errors, `${path}.pairsWellWith`, "required array");
  else validateArrayOfStrings(value.pairsWellWith, `${path}.pairsWellWith`, errors);
  if (!Array.isArray(value.neverWith)) err(errors, `${path}.neverWith`, "required array");
  else validateArrayOfStrings(value.neverWith, `${path}.neverWith`, errors);
}

function validateStateBundle(value, path, errors) {
  if (value == null) return;
  if (!isObj(value)) return err(errors, path, "must be an object when present");
  if (typeof value.copy !== "string" || !value.copy) {
    err(errors, `${path}.copy`, "required non-empty string");
  }
}

function validateConfirmationRequirements(value, path, errors) {
  if (value == null) return;
  if (!Array.isArray(value)) return err(errors, path, "must be an array when present");
  for (let i = 0; i < value.length; i++) {
    const r = value[i];
    if (!isObj(r)) { err(errors, `${path}[${i}]`, "must be an object"); continue; }
    if (typeof r.effectType !== "string" || !r.effectType) {
      err(errors, `${path}[${i}].effectType`, "required non-empty string");
    }
    if (!VALID_CONFIRMATION_LEVELS.has(r.level)) {
      err(errors, `${path}[${i}].level`, `must be one of ${[...VALID_CONFIRMATION_LEVELS].join(",")}`);
    }
  }
}

function validateUIHints(value, path, errors) {
  if (value == null) return;
  if (!isObj(value)) return err(errors, path, "must be an object when present");
  if (value.preferredArchetype != null && !VALID_ARCHETYPES.has(value.preferredArchetype)) {
    err(errors, `${path}.preferredArchetype`, `must be one of ${[...VALID_ARCHETYPES].join(",")}`);
  }
  if (value.density != null && (typeof value.density !== "number" || value.density < 0 || value.density > 1)) {
    err(errors, `${path}.density`, "must be a number in [0,1] when present");
  }
  if (value.layoutBias != null && typeof value.layoutBias !== "string") {
    err(errors, `${path}.layoutBias`, "must be a string when present");
  }
}

function validateHandoffSurface(value, path, errors) {
  if (value == null) return;
  if (!isObj(value)) return err(errors, path, "must be an object when present");
  if (value.exportedSlots != null) {
    validateArrayOfStrings(value.exportedSlots, `${path}.exportedSlots`, errors);
  }
  if (value.transportTypeIds != null) {
    validateArrayOfStrings(value.transportTypeIds, `${path}.transportTypeIds`, errors);
  }
}

export function validateComponentAbiExt(abiExt) {
  const errors = [];
  if (!isObj(abiExt)) {
    return { ok: false, errors: ["abiExt: required object"] };
  }
  if (typeof abiExt.componentId !== "string" || abiExt.componentId.length < 3) {
    err(errors, "componentId", "required string (len >= 3)");
  }
  if (typeof abiExt.version !== "string" || !abiExt.version) {
    err(errors, "version", "required string");
  }
  if (!VALID_SEMANTIC_ROLES.has(abiExt.semanticRole)) {
    err(errors, "semanticRole", `must be one of ${[...VALID_SEMANTIC_ROLES].join(",")}`);
  }
  if (abiExt.interactionAffordances != null) {
    if (!Array.isArray(abiExt.interactionAffordances)) {
      err(errors, "interactionAffordances", "must be an array when present");
    } else {
      for (let i = 0; i < abiExt.interactionAffordances.length; i++) {
        validateInteractionAffordance(
          abiExt.interactionAffordances[i],
          `interactionAffordances[${i}]`,
          errors
        );
      }
    }
  }
  if (abiExt.dataShape != null) {
    if (!isObj(abiExt.dataShape)) err(errors, "dataShape", "must be object when present");
    else if (abiExt.dataShape.shape != null && typeof abiExt.dataShape.shape !== "string") {
      err(errors, "dataShape.shape", "must be a string when present");
    }
  }
  validateUIHints(abiExt.uiHints, "uiHints", errors);
  validateConfirmationRequirements(abiExt.confirmationRequirements, "confirmationRequirements", errors);
  validateComposabilityTags(abiExt.composabilityTags, "composabilityTags", errors);
  validateStateBundle(abiExt.failureState, "failureState", errors);
  validateStateBundle(abiExt.emptyState, "emptyState", errors);
  validateStateBundle(abiExt.loadingState, "loadingState", errors);
  validateHandoffSurface(abiExt.handoffSurface, "handoffSurface", errors);

  if (errors.length) return { ok: false, errors };
  return { ok: true };
}

// Combined validator: returns ok when manifest has no abiExt, or when abiExt
// validates cleanly. Used by registry admission at Phase 3 when the field
// starts flowing through the catalog.
export function validateManifestAbiExt(manifest) {
  if (!isObj(manifest)) return { ok: false, errors: ["manifest: required object"] };
  if (manifest.abiExt == null) return { ok: true };
  const res = validateComponentAbiExt({
    componentId: manifest.abiExt.componentId || manifest.componentId,
    version: manifest.abiExt.version || manifest.version,
    ...manifest.abiExt
  });
  return res;
}
