export function makeProviderReadHandler({ readProvider, resolveQuery } = {}) {
  if (typeof readProvider !== "function") {
    throw new Error("makeProviderReadHandler: readProvider function required");
  }
  const queryResolver = typeof resolveQuery === "function" ? resolveQuery : () => null;

  return async (eff, ctx) => {
    const args = eff?.args && typeof eff.args === "object" ? eff.args : {};
    const provider = String(args.provider || "");
    const resource = String(args.resource || "");
    if (!provider) throw new Error("Provider.Read: args.provider required");
    if (!resource) throw new Error("Provider.Read: args.resource required");
    const accountId = String(args.accountId || "");
    const authEffectId = String(args.authEffectId || "");
    const query = queryResolver(eff);
    const authOutcome = authEffectId && ctx?.getOutcome ? ctx.getOutcome(authEffectId) : null;

    const result = await readProvider(
      {
        provider,
        resource,
        accountId,
        authEffectId,
        authOutcome,
        query,
        effectId: String(eff?.effectId || "")
      },
      ctx || null
    );
    if (!result || typeof result !== "object") {
      throw new Error("Provider.Read: adapter returned invalid result");
    }
    return result;
  };
}
