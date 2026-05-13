// UI-EBRM energy scoring for UIGraph candidates.
//
// Scores UIGraph candidates using either trained model weights
// or a heuristic fallback when no trained model is available.

import { isObj, toFinite, clamp01 } from "../util/helpers.js";
import { extractUIGraphFeatures, featuresToFloat32, FEATURE_NAMES } from "./feature-space.js";

/**
 * Score a UIGraph candidate using the UI-EBRM model.
 * Returns a scalar energy score (higher = better).
 *
 * @param {{ model: object, uiGraph: object, role?: string, controls?: object }} opts
 * @returns {number}
 */
export function scoreUIGraphEnergy({ model, uiGraph, role, controls } = {}) {
  if (!isObj(model)) throw new Error("scoreUIGraphEnergy: model required");
  if (!isObj(uiGraph)) return -Infinity;

  const features = extractUIGraphFeatures(uiGraph);
  const featureVec = featuresToFloat32(features);

  const weights = model.weights?.global;
  if (!weights || !Array.isArray(weights) || weights.length === 0) {
    return heuristicScore(features);
  }

  let score = toFinite(model.bias?.global, 0);
  const len = Math.min(featureVec.length, weights.length);
  for (let i = 0; i < len; i++) {
    score += featureVec[i] * toFinite(weights[i], 0);
  }
  return score;
}

/**
 * Score a single primitive node within a UIGraph.
 * Returns a per-node energy contribution.
 *
 * @param {{ model: object, primitiveNode: object, features?: Record<string, number> }} opts
 * @returns {number}
 */
export function scoreUIGraphLocal({ model, primitiveNode, features } = {}) {
  if (!isObj(primitiveNode)) return 0;

  const weights = model?.weights?.local;
  if (!weights || !Array.isArray(weights) || weights.length === 0) return 0;

  const nodeFeatures = isObj(features) ? featuresToFloat32(features) : new Float32Array(0);
  let score = toFinite(model?.bias?.local, 0);
  const len = Math.min(nodeFeatures.length, weights.length);
  for (let i = 0; i < len; i++) {
    score += nodeFeatures[i] * toFinite(weights[i], 0);
  }
  return score;
}

/**
 * Score a UIGraph candidate and return both energy and feature details.
 *
 * @param {{ model: object, uiGraph: object, role?: string, controls?: object }} opts
 * @returns {{ energy: number, features: Record<string, number>, featureVec: Float32Array }}
 */
export function scoreUIGraphEnergyDetailed({ model, uiGraph, role, controls } = {}) {
  if (!isObj(model)) throw new Error("scoreUIGraphEnergyDetailed: model required");
  if (!isObj(uiGraph)) {
    return { energy: -Infinity, features: {}, featureVec: new Float32Array(0) };
  }

  const features = extractUIGraphFeatures(uiGraph);
  const featureVec = featuresToFloat32(features);
  const energy = scoreUIGraphEnergy({ model, uiGraph, role, controls });

  return { energy, features, featureVec };
}

/**
 * Weighted heuristic scoring when no trained model is available.
 * Assigns weights based on domain knowledge of UIGraph quality factors.
 *
 * @param {Record<string, number>} features
 * @returns {number}
 */
function heuristicScore(features) {
  let score = 0;

  // Binding correctness is critical (weight: 3.0)
  score += clamp01(toFinite(features.bindingValidityRatio, 0)) * 3.0;

  // Reading flow matters for usability (weight: 1.5)
  score += clamp01(toFinite(features.readingFlowScore, 0)) * 1.5;

  // Visual balance contributes to perceived quality (weight: 1.0)
  score += clamp01(toFinite(features.visualBalance, 0)) * 1.0;

  // Reasonable depth is good; prefer 1-5 depth range (weight: 0.5)
  const depth = toFinite(features.depth, 0);
  score += Math.min(depth, 5) / 5 * 0.5;

  // Lower interaction burden is better (weight: -0.1 per interaction)
  score -= toFinite(features.interactionCount, 0) * 0.1;

  // Layouts provide structure (weight: 0.5)
  score += clamp01(toFinite(features.layoutPrimitiveRatio, 0)) * 0.5;

  return score;
}
