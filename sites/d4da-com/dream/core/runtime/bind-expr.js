// Binding expression parser/evaluator for UIGraph composition.
//
// Binding expressions resolve data from a context object with shape:
//   { params, inputs, derived, ctx }
//
// Grammar (restricted, no computed properties or function calls):
//   expr     = "$." root segment*
//   root     = "params" | "inputs" | "derived" | "ctx"
//   segment  = "." identifier | "[" integer "]"
//
// This module is pure and synchronous.

import { isObj } from "../util/helpers.js";

const VALID_ROOTS = new Set(["params", "inputs", "derived", "ctx"]);
const EXPR_RE = /^\$\.(params|inputs|derived|ctx)(\.[a-zA-Z_][a-zA-Z0-9_]*|\[\d+\])*$/;

// Prototype-pollution guard: block dangerous property names during traversal.
const BLOCKED_KEYS = new Set(["__proto__", "constructor", "prototype"]);

/**
 * Validate a binding expression string.
 * @param {string} expr
 * @returns {{ ok: true } | { ok: false, error: string }}
 */
export function validateBindExpr(expr) {
  if (typeof expr !== "string") {
    return { ok: false, error: "expression must be a string" };
  }
  if (expr === "") {
    return { ok: false, error: "expression must not be empty" };
  }
  if (!expr.startsWith("$.")) {
    return { ok: false, error: "expression must start with '$.'"};
  }
  if (!EXPR_RE.test(expr)) {
    return { ok: false, error: `invalid binding expression: ${expr}` };
  }
  // Check for blocked keys in parsed segments.
  const path = parseSegments(expr);
  if (path !== null) {
    for (const seg of path) {
      if (typeof seg === "string" && BLOCKED_KEYS.has(seg)) {
        return { ok: false, error: `forbidden property name: ${seg}` };
      }
    }
  }
  return { ok: true };
}

/**
 * Parse a binding expression into a path array. Returns null if invalid.
 * @param {string} expr
 * @returns {Array<string|number>|null}
 */
export function parseBindExpr(expr) {
  const v = validateBindExpr(expr);
  if (!v.ok) return null;
  return parseSegments(expr);
}

/**
 * Evaluate a parsed path against a data context.
 * @param {Array<string|number>} path
 * @param {{ params?: any, inputs?: any, derived?: any, ctx?: any }} context
 * @returns {any}
 */
export function evaluateBindPath(path, context) {
  if (!Array.isArray(path) || path.length === 0) return undefined;
  if (!isObj(context)) return undefined;

  let cur = context;
  for (const seg of path) {
    if (cur == null) return undefined;
    if (typeof seg === "string" && BLOCKED_KEYS.has(seg)) return undefined;
    if (typeof seg === "number") {
      if (!Array.isArray(cur)) return undefined;
      if (seg < 0 || seg >= cur.length) return undefined;
      cur = cur[seg];
    } else {
      if (typeof cur !== "object") return undefined;
      if (!Object.prototype.hasOwnProperty.call(cur, seg)) return undefined;
      cur = cur[seg];
    }
  }
  return cur;
}

/**
 * Convenience: parse + evaluate in one call. Returns undefined for invalid expressions.
 * @param {string} expr
 * @param {{ params?: any, inputs?: any, derived?: any, ctx?: any }} context
 * @returns {any}
 */
export function resolveBindExpr(expr, context) {
  const path = parseBindExpr(expr);
  if (path === null) return undefined;
  return evaluateBindPath(path, context);
}

/**
 * Validate all bind expressions in a bind map.
 * A bind map is an object whose values are binding expression strings.
 * @param {Record<string, string>} bindMap
 * @returns {{ ok: true } | { ok: false, errors: string[] }}
 */
export function validateBindMap(bindMap) {
  if (!isObj(bindMap)) {
    return { ok: false, errors: ["bindMap must be a plain object"] };
  }
  const errors = [];
  for (const [key, expr] of Object.entries(bindMap)) {
    const v = validateBindExpr(expr);
    if (!v.ok) {
      errors.push(`${key}: ${v.error}`);
    }
  }
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true };
}

// ── internal ────────────────────────────────────────────────────────────

/**
 * Parse segments from a validated expression string.
 * Assumes the expression already matches EXPR_RE.
 * @param {string} expr
 * @returns {Array<string|number>}
 */
function parseSegments(expr) {
  // Strip leading "$."
  const body = expr.slice(2);
  const segments = [];
  let i = 0;
  while (i < body.length) {
    if (body[i] === ".") {
      // Dot-separated identifier.
      i++; // skip "."
      let end = i;
      while (end < body.length && body[end] !== "." && body[end] !== "[") end++;
      if (end === i) return null;
      segments.push(body.slice(i, end));
      i = end;
    } else if (body[i] === "[") {
      // Bracket index.
      i++; // skip "["
      let end = i;
      while (end < body.length && body[end] !== "]") end++;
      if (end === i || end >= body.length) return null;
      segments.push(Number(body.slice(i, end)));
      i = end + 1; // skip "]"
    } else {
      // First segment (the root) — read until "." or "[" or end.
      let end = i;
      while (end < body.length && body[end] !== "." && body[end] !== "[") end++;
      segments.push(body.slice(i, end));
      i = end;
    }
  }
  return segments;
}
