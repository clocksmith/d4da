function normalizeScopes(scopes) {
  if (!Array.isArray(scopes)) return [];
  const out = [];
  const seen = new Set();
  for (const raw of scopes) {
    const s = String(raw || "").trim();
    if (!s || seen.has(s)) continue;
    seen.add(s);
    out.push(s);
  }
  out.sort((a, b) => a.localeCompare(b));
  return out;
}

export function makeAuthTokenResolveHandler({ resolveToken } = {}) {
  if (typeof resolveToken !== "function") {
    throw new Error("makeAuthTokenResolveHandler: resolveToken function required");
  }

  return async (eff, ctx) => {
    const args = eff?.args && typeof eff.args === "object" ? eff.args : {};
    const provider = String(args.provider || "");
    if (!provider) throw new Error("Auth.Token.Resolve: args.provider required");
    const accountId = String(args.accountId || "");
    const scopes = normalizeScopes(args.scopes);
    const interactive = !!args.interactive;
    const audience = args.audience != null ? String(args.audience) : null;
    const prompt = args.prompt != null ? String(args.prompt) : null;

    const resolved = await resolveToken(
      { provider, accountId, scopes, interactive, audience, prompt, effectId: String(eff?.effectId || "") },
      ctx || null
    );
    if (!resolved || typeof resolved !== "object") {
      throw new Error("Auth.Token.Resolve: resolver returned invalid result");
    }
    return resolved;
  };
}
