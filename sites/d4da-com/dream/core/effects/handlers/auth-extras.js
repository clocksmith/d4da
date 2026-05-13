// core/effects/handlers/auth-extras.js
//
// Auth.Passkey (WebAuthn), Auth.Credential (Credential Management),
// Auth.Federated (FedCM), Pay.Request (Payment Request), Contact.Pick
// (Contact Picker).

function getNav(navInjected) { return navInjected || (typeof navigator !== "undefined" ? navigator : null); }

export function makeAuthPasskeyHandler({ navigator: navInjected = null } = {}) {
  return async (eff) => {
    const nav = getNav(navInjected);
    if (!nav?.credentials?.get && !nav?.credentials?.create) return { ok: false, error: { code: "auth_passkey.unavailable", message: "Auth.Passkey: WebAuthn unavailable" } };
    const args = eff?.args || {};
    const op = String(args.operation || "get");
    if (op === "create") {
      if (typeof nav.credentials.create !== "function") return { ok: false, error: { code: "auth_passkey.unavailable", message: "Auth.Passkey: credentials.create unavailable" } };
      const cred = await nav.credentials.create({ publicKey: args.publicKey || {} });
      return { ok: !!cred, credentialId: cred?.id || null };
    }
    const cred = await nav.credentials.get({ publicKey: args.publicKey || {}, mediation: args.mediation || "optional" });
    return { ok: !!cred, credentialId: cred?.id || null };
  };
}

export function makeAuthCredentialHandler({ navigator: navInjected = null } = {}) {
  return async () => {
    const nav = getNav(navInjected);
    if (!nav?.credentials?.get) return { ok: false, error: { code: "auth_credential.unavailable", message: "Auth.Credential: Credential Management unavailable" } };
    const cred = await nav.credentials.get({ password: true, mediation: "optional" });
    return { ok: !!cred, id: cred?.id || null, type: cred?.type || null };
  };
}

export function makeAuthFederatedHandler({ navigator: navInjected = null } = {}) {
  return async (eff) => {
    const nav = getNav(navInjected);
    if (!nav?.credentials?.get) return { ok: false, error: { code: "auth_federated.unavailable", message: "Auth.Federated: FedCM unavailable" } };
    const args = eff?.args || {};
    const cred = await nav.credentials.get({ identity: args.identity || { providers: [] }, mediation: args.mediation || "optional" });
    return { ok: !!cred, token: cred?.token || null };
  };
}

export function makePayRequestHandler({ Ctor = null } = {}) {
  return async (eff) => {
    const PR = Ctor || (typeof globalThis.PaymentRequest === "function" ? globalThis.PaymentRequest : null);
    if (typeof PR !== "function") return { ok: false, error: { code: "pay_request.unavailable", message: "Pay.Request: PaymentRequest unavailable" } };
    const args = eff?.args || {};
    if (!Array.isArray(args.methodData) || !args.details) return { ok: false, error: { code: "pay_request.bad_args", message: "Pay.Request: methodData[] and details required" } };
    const req = new PR(args.methodData, args.details);
    const can = typeof req.canMakePayment === "function" ? await req.canMakePayment() : true;
    if (!can) return { ok: false, error: { code: "pay_request.cannot_pay", message: "Pay.Request: no available method" } };
    const response = await req.show();
    await response.complete?.("success");
    return { ok: true, methodName: response?.methodName || null };
  };
}

export function makeContactPickHandler({ navigator: navInjected = null } = {}) {
  return async (eff) => {
    const nav = getNav(navInjected);
    if (!nav?.contacts?.select) return { ok: false, error: { code: "contact_pick.unavailable", message: "Contact.Pick: Contact Picker unavailable" } };
    const args = eff?.args || {};
    const properties = Array.isArray(args.properties) && args.properties.length ? args.properties.map(String) : ["name", "email", "tel"];
    const opts = args.multiple ? { multiple: true } : {};
    const contacts = await nav.contacts.select(properties, opts);
    return { ok: true, contacts: contacts.map((c) => ({ name: c.name || null, email: c.email || null, tel: c.tel || null })) };
  };
}
