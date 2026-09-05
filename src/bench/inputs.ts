/** Fixed workload identities; no global Math.random/Date override. */
export const BENCHMARK_INPUTS = Object.freeze({ schema: 'd4da.substrate-inputs/v1',
  epochMs: 1700000000000, joinSeed: 20481, joinRowsPerSide: 100000,
  canvasPoints: 100000, canvasWidth: 800, canvasHeight: 400, canvasDurationMs: 5000 });
export function benchmarkRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; };
}
