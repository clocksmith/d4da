import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

for (const file of [
  "../public/js/d4da-analytics.js",
  "../sites/d4da-com/js/d4da-analytics.js",
]) {
  test(file + " exposes only an inert analytics shim", () => {
    const code = readFileSync(new URL(file, import.meta.url), "utf8");
    const forbidden = () => assert.fail("Analytics must not touch browser data or the network");
    const window = {
      get location() { return forbidden(); },
      get navigator() { return forbidden(); },
      get sessionStorage() { return forbidden(); },
      addEventListener: forbidden,
    };
    runInNewContext(code, { window, fetch: forbidden, get document() { return forbidden(); } });
    assert.equal(window.D4DAAnalytics.isReady(), false);
    assert.equal(window.D4DAAnalytics.consentStatus(), "off");
    assert.equal(window.D4DAAnalytics.track("event", { ignored: "unsafe test value" }), false);
    assert.equal(window.D4DAAnalytics.pageView(), false);
  });
}

const legacy = readFileSync(new URL("../public/js/d4da-analytics.js", import.meta.url), "utf8");
const hosted = readFileSync(new URL("../sites/d4da-com/js/d4da-analytics.js", import.meta.url), "utf8");

function fixture() {
  const saved = new Map();
  const listeners = {};
  const window = {
    navigator: {},
    localStorage: { getItem: k => saved.get(k), setItem: (k, v) => saved.set(k, v) },
    addEventListener: (type, listener) => { listeners[type] = listener; },
  };
  window.self = window.top = window;
  const module = { exports: {} };
  runInNewContext(hosted, { window, module, fetch: () => assert.fail("no network") });
  return { window, saved, listeners, api: module.exports };
}

test("both exports share a byte-identical disabled-only implementation", () => {
  assert.equal(legacy, hosted);
  assert.equal(fixture().api.COLLECTION_ENABLED, false);
});

test("only fixed demo lifecycle categories, coarse timestamps and renderer classes reach the mock", () => {
  const { window, saved, api } = fixture();
  saved.set(api.CONSENT_KEY, "granted");
  const gate = api.createGate({ browser: window, enabled: true });
  let at = 0;
  const sent = [];
  const send = (to, name, payload) => sent.push([to, name, { ...payload }]);
  const first = api.createReadiness({ gate, send, now: () => at });
  at = 2200;
  assert.equal(first.ready("webgl"), true);
  assert.equal(first.failed(), false);
  const second = api.createReadiness({ gate, send, now: () => at });
  at = 13000;
  assert.equal(second.failed(Error("raw private error")), true);
  assert.deepEqual(sent, [
    ["G-8QPKEV06ZP", "experience_start", { experience_id: "world" }],
    ["G-8QPKEV06ZP", "experience_ready", { experience_id: "world", renderer: "fallback", time_bucket: "1_to_3s" }],
    ["G-8QPKEV06ZP", "experience_start", { experience_id: "world" }],
    ["G-8QPKEV06ZP", "experience_outcome", { experience_id: "world", outcome: "failed", time_bucket: "10s_or_more" }],
  ]);
});

test("unset, GPC, embedded, GA-disable and revoked timelines fail closed", () => {
  const { window, saved, api, listeners } = fixture();
  const gate = api.createGate({ browser: window, enabled: true });
  const sent = [];
  const create = () => api.createReadiness({ gate, send: (...x) => sent.push(x), now: () => 0 });
  const before = create();
  saved.set(api.CONSENT_KEY, "granted");
  assert.equal(before.ready("webgpu"), false);
  window.navigator.globalPrivacyControl = true;
  assert.equal(create().failed(), false);
  window.navigator.globalPrivacyControl = false;
  window.top = {};
  assert.equal(create().failed(), false);
  window.top = window;
  window["ga-disable-" + api.DESTINATION] = true;
  assert.equal(create().failed(), false);
  delete window["ga-disable-" + api.DESTINATION];
  assert.equal(sent.length, 0);
  const attempt = create();
  listeners.storage({ key: api.CONSENT_KEY });
  assert.equal(attempt.ready("webgpu"), false);
  const again = create();
  gate.revoke();
  assert.equal(again.ready("secret-probe"), false);
  assert.deepEqual(sent.map(row => row[1]), ["experience_start", "experience_start"]);
});

test("revocation before the mocked tag loads clears the queue and sends no update", () => {
  const { window, saved, api } = fixture();
  const handlers = {};
  const script = {
    addEventListener(name, fn) { handlers[name] = fn; },
    remove() { this.removed = true; },
  };
  let loads = 0;
  window.document = { createElement: () => script, head: { append: () => { loads += 1; } } };
  saved.set(api.CONSENT_KEY, "granted");
  const gate = api.createGate({ browser: window, enabled: true });
  const send = api.createGoogleTagSender({ browser: window, gate });
  assert.equal(send(api.DESTINATION, "other_event", { experience_id: "world" }), false);
  assert.equal(api.createReadiness({ gate, send, now: () => 1 }).ready("webgpu"), true);
  assert.equal(loads, 1);
  assert.deepEqual(Array.from(window.dataLayer, item => item[0]), ["consent", "js", "config"]);
  assert.equal(gate.revoke(), true);
  handlers.load();
  assert.equal(script.removed, true);
  assert.equal(window["ga-disable-" + api.DESTINATION], true);
  assert.equal(window.dataLayer.length, 0);
  assert.equal(send(api.DESTINATION, "experience_start", { experience_id: "world" }), false);
});

test("consent status distinguishes build off, awaiting, blocked and allowed without a sender", () => {
  const { window, api } = fixture();
  assert.equal(api.createGate({ browser: window }).status(), "off");
  const gate = api.createGate({ browser: window, enabled: true });
  assert.equal(gate.status(), "awaiting_consent");
  assert.equal(gate.grant(), true);
  assert.equal(gate.status(), "allowed");
  window.navigator.globalPrivacyControl = true;
  assert.equal(gate.status(), "blocked");
  window.navigator.globalPrivacyControl = false;
  assert.equal(gate.revoke(), true);
  assert.equal(gate.status(), "blocked");
});
