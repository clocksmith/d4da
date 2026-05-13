// Store.Read/Store.Write effect handlers over a KV store.

export function makeStoreReadHandler({ kv }) {
  if (!kv) throw new Error("makeStoreReadHandler: kv required");
  return async (eff) => {
    const ns = String(eff?.args?.namespace || "");
    const key = String(eff?.args?.key || "");
    const value = await kv.get({ namespace: ns, key });
    return { ok: true, namespace: ns, key, value };
  };
}

export function makeStoreWriteHandler({ kv, resolveValue }) {
  if (!kv) throw new Error("makeStoreWriteHandler: kv required");
  const resolver = typeof resolveValue === "function" ? resolveValue : null;
  return async (eff) => {
    const ns = String(eff?.args?.namespace || "");
    const key = String(eff?.args?.key || "");
    const value = resolver ? resolver(eff) : null;
    await kv.set({ namespace: ns, key, value });
    return { ok: true, namespace: ns, key };
  };
}

