function normalizeNamespace(namespace) {
  const ns = String(namespace || "vault").trim();
  if (!ns) return "vault";
  return ns;
}

function buildVaultClient({ vault, kv, namespace = "vault" } = {}) {
  if (vault && typeof vault === "object" && typeof vault.get === "function" && typeof vault.set === "function") {
    return {
      get: (key) => vault.get({ key }),
      set: (key, value) => vault.set({ key, value })
    };
  }
  if (!kv) throw new Error("makeVault handlers: vault or kv store required");
  const ns = normalizeNamespace(namespace);
  return {
    get: (key) => kv.get({ namespace: ns, key }),
    set: (key, value) => kv.set({ namespace: ns, key, value })
  };
}

export function makeVaultReadHandler({ vault, kv, namespace = "vault" } = {}) {
  const client = buildVaultClient({ vault, kv, namespace });
  return async (eff) => {
    const key = String(eff?.args?.key || "");
    if (!key) throw new Error("Vault.Read: args.key required");
    const value = await client.get(key);
    return { ok: true, key, value };
  };
}

export function makeVaultWriteHandler({
  vault,
  kv,
  namespace = "vault",
  resolveValue = null
} = {}) {
  const client = buildVaultClient({ vault, kv, namespace });
  const resolver = typeof resolveValue === "function" ? resolveValue : null;
  return async (eff) => {
    const key = String(eff?.args?.key || "");
    if (!key) throw new Error("Vault.Write: args.key required");
    const value = resolver ? resolver(eff) : null;
    await client.set(key, value);
    return { ok: true, key };
  };
}
