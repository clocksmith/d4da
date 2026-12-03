// Relevance scoring consumes retrieved candidates. It cannot select graph edges,
// satisfy task requirements, or authorize effects. Legacy mode names are retained
// at the API boundary; embedding similarity is not a trained cross-encoder.
export async function rankRelevance({ rows, mode, intentText, nowIso, scoreText, energyProvider }) {
  const scores = new Map();
  if (mode === "energy") {
    if (typeof energyProvider?.score !== "function") throw new Error("selectPriors: rerankMode=energy requires energyRerankProvider.score");
    for (const row of rows) {
      const score = await energyProvider.score({ intentText, nowIso,
        candidateText: row.candidateText, candidateId: row.retrieved.candidateId,
        componentId: row.retrieved.componentId, version: row.retrieved.version });
      if (!Number.isFinite(score)) throw new Error(`selectPriors: energy rerank score is not finite for ${row.retrieved.candidateId}`);
      scores.set(row.retrieved.candidateId, score);
    }
  } else {
    if (mode !== "linear" && mode !== "pairwise") throw new Error(`unsupported relevance mode: ${mode}`);
    for (const row of rows) scores.set(row.retrieved.candidateId, await scoreText(row.candidateText, row.retrieved.candidateId));
    if (mode === "pairwise") {
      const votes = new Map(rows.map(r => [r.retrieved.candidateId, 0]));
      const pairText = (a, b) => ["task: pairwise candidate relevance", `query: ${intentText}`, `candidate: ${a.candidateText}`, `opponent: ${b.candidateText}`].join("\n");
      for (let i = 0; i < rows.length; i++) {
        for (let j = i + 1; j < rows.length; j++) {
          const a = rows[i], b = rows[j];
          const left = await scoreText(pairText(a, b), a.retrieved.candidateId);
          const right = await scoreText(pairText(b, a), b.retrieved.candidateId);
          const winner = left > right ? a : right > left ? b
            : a.retrieved.candidateId.localeCompare(b.retrieved.candidateId) <= 0 ? a : b;
          const id = winner.retrieved.candidateId;
          votes.set(id, votes.get(id) + 1);
        }
      }
      for (const [id, vote] of votes) scores.set(id, vote + scores.get(id) * 1e-6);
    }
  }
  return rows.map(row => ({ ...row.retrieved, score: scores.get(row.retrieved.candidateId),
    ...(row.matchedParts.length ? { matchedParts: row.matchedParts.slice() } : {}), stage: "rerank" }))
    .sort((a, b) => (b.score - a.score) || a.candidateId.localeCompare(b.candidateId));
}
