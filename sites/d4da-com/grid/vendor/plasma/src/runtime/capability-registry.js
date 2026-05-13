import { assertStageSlot } from "./stage-slots.js";

const CAPABILITY_REGISTRY_VERSION = "plasma.capability-registry.v0";

export function validateCapabilityRegistration(registration) {
  const errors = [];
  if (!isObj(registration)) return { ok: false, errors: ["registration must be an object"] };
  if (registration.contractVersion !== "pipeline-stage-contract.v0") {
    errors.push("contractVersion must be pipeline-stage-contract.v0");
  }
  try {
    assertStageSlot(registration.stageSlot);
  } catch (error) {
    errors.push(error.message);
  }
  for (const field of ["capabilityId", "implementationRef", "TinSchemaRef", "ToutSchemaRef"]) {
    if (!nonEmptyString(registration[field])) errors.push(`${field} must be a non-empty string`);
  }
  if (registration.boundaryPolicyRef != null && !nonEmptyString(registration.boundaryPolicyRef)) {
    errors.push("boundaryPolicyRef must be a non-empty string when present");
  }
  if (registration.conformanceBundle != null && !nonEmptyString(registration.conformanceBundle)) {
    errors.push("conformanceBundle must be a non-empty string when present");
  }
  if (registration.energySpec != null && !isObj(registration.energySpec)) {
    errors.push("energySpec must be an object when present");
  }
  return { ok: errors.length === 0, errors };
}

export function assertCapabilityRegistration(registration) {
  const result = validateCapabilityRegistration(registration);
  if (!result.ok) {
    throw new Error(`invalid capability registration: ${result.errors.join("; ")}`);
  }
  return registration;
}

export function validateCapabilityRegistry(registry) {
  const errors = [];
  if (!isObj(registry)) return { ok: false, errors: ["registry must be an object"] };
  if (registry.schemaVersion !== CAPABILITY_REGISTRY_VERSION) {
    errors.push(`schemaVersion must be ${CAPABILITY_REGISTRY_VERSION}`);
  }
  if (!nonEmptyString(registry.profileId)) errors.push("profileId must be a non-empty string");
  if (!Array.isArray(registry.capabilities)) {
    errors.push("capabilities must be an array");
  }
  const seen = new Set();
  for (const [index, registration] of (registry.capabilities || []).entries()) {
    const result = validateCapabilityRegistration(registration);
    for (const error of result.errors) errors.push(`capabilities[${index}]: ${error}`);
    const key = `${registration?.stageSlot || ""}:${registration?.capabilityId || ""}`;
    if (seen.has(key)) errors.push(`duplicate capability registration: ${key}`);
    seen.add(key);
  }
  return { ok: errors.length === 0, errors };
}

export function assertCapabilityRegistry(registry) {
  const result = validateCapabilityRegistry(registry);
  if (!result.ok) {
    throw new Error(`invalid capability registry: ${result.errors.join("; ")}`);
  }
  return registry;
}

function nonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function isObj(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

