import { isObj } from "../util/helpers.js";

// compose-profile-substitution.js
//
// Minimal templating language for ComposeProfile.effectArgTemplates. When
// a template's `args` contain a string of the form "${path}" exactly, the
// reference is resolved against a substitution context derived from the
// TaskContract. The resolved value replaces the placeholder, preserving
// the resolved type (array, string, etc.).
//
// Why this exists: profiles like intent_profile.dinner_movie.v0 emit
// Provider.Read effect args with static query parameters (e.g. cuisine
// filter). To honor user intent like "no pizza, we had pizza yesterday",
// the negation span detected by the projector must reach the runtime
// effect args. We thread that here, deterministically and auditably.
//
// Recognized references:
//   ${spans.negations}          - array of negation noun phrases extracted
//                                 from TaskContract.spans (kind=negation)
//   ${spans.dates}              - array of date strings (kind=date_ref)
//   ${spans.urls}               - array of URLs (kind=url)
//   ${spans.providers}          - array of provider hints (kind=provider_ref)
//   ${spans.files}              - array of file refs (kind=file_ref)
//   ${spans.quotedTexts}        - array of quoted-text fragments
//
// Unresolved references resolve to null and are filtered out of array
// containers (so a profile that requests an array stays an array even
// when no spans matched).

const NEGATION_PREFIX = /^(?:no|not|without|except|skip|avoid|hate|hated)\s+/i;

function spanRefToNoun(span) {
  const ref = String(span?.ref || "");
  if (!ref.startsWith("negation:")) return null;
  const phrase = ref.slice("negation:".length).trim();
  if (!phrase) return null;
  // Strip the negation marker so "no pizza" -> "pizza".
  const noun = phrase.replace(NEGATION_PREFIX, "").trim();
  return noun || phrase;
}

function spanRefAsValue(span) {
  const ref = String(span?.ref || "");
  if (!ref) return null;
  const i = ref.indexOf(":");
  return i >= 0 ? ref.slice(i + 1) : ref;
}

export function buildSubstitutionContext(taskContract) {
  if (!isObj(taskContract)) return null;
  const spans = Array.isArray(taskContract.spans) ? taskContract.spans : [];
  const ctx = {
    spans: {
      negations: [],
      dates: [],
      urls: [],
      providers: [],
      files: [],
      quotedTexts: []
    }
  };
  for (const span of spans) {
    const kind = String(span?.kind || "");
    if (kind === "negation") {
      const noun = spanRefToNoun(span);
      if (noun) ctx.spans.negations.push(noun);
      continue;
    }
    const value = spanRefAsValue(span);
    if (!value) continue;
    if (kind === "date_ref") ctx.spans.dates.push(value);
    else if (kind === "url") ctx.spans.urls.push(value);
    else if (kind === "provider_ref") ctx.spans.providers.push(value);
    else if (kind === "file_ref") ctx.spans.files.push(value);
    else if (kind === "quoted_text") ctx.spans.quotedTexts.push(value);
  }
  return Object.freeze({
    spans: Object.freeze({
      negations: Object.freeze(ctx.spans.negations),
      dates: Object.freeze(ctx.spans.dates),
      urls: Object.freeze(ctx.spans.urls),
      providers: Object.freeze(ctx.spans.providers),
      files: Object.freeze(ctx.spans.files),
      quotedTexts: Object.freeze(ctx.spans.quotedTexts)
    })
  });
}

const REFERENCE_PATTERN = /^\$\{([a-zA-Z0-9_.]+)\}$/;

function resolvePath(ctx, path) {
  const parts = String(path || "").split(".");
  let cur = ctx;
  for (const part of parts) {
    if (cur == null || typeof cur !== "object") return null;
    cur = cur[part];
  }
  return cur === undefined ? null : cur;
}

// substituteArgs — recursively walks `args`, replacing string placeholders
// of the form ${path} with resolved values. Unresolved references in
// arrays are dropped; unresolved references in objects/scalars become
// null. Mixed strings (e.g., "prefix ${ref} suffix") are left as-is.
export function substituteArgs(value, ctx) {
  if (!ctx) return value;
  if (typeof value === "string") {
    const match = value.match(REFERENCE_PATTERN);
    if (!match) return value;
    const resolved = resolvePath(ctx, match[1]);
    return resolved === undefined ? null : resolved;
  }
  if (Array.isArray(value)) {
    const out = [];
    for (const item of value) {
      const resolved = substituteArgs(item, ctx);
      if (resolved === null || resolved === undefined) continue;
      // Spreading an array reference into an array container is the
      // common case ("excludeItems": "${spans.negations}"). When the
      // reference resolves to an array, replace the original array
      // verbatim — but here we're *inside* an array, so we keep
      // individual elements scalar.
      out.push(resolved);
    }
    return out;
  }
  if (isObj(value)) {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      const resolved = substituteArgs(v, ctx);
      // Drop keys whose value resolved to null AND was a reference (we
      // can't distinguish here, so we keep the null — the runtime will
      // skip empty filters appropriately).
      out[k] = resolved;
    }
    return out;
  }
  return value;
}
