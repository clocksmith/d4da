// synth-fallback.js
//
// Last-resort effect handler: when a real handler returns ok:false, throws,
// or produces an empty/null outcome, synth-fallback steps in with a
// plausible outcome shaped by the effect's type + args. The bundle layer
// reads `ctx.outcomesByEffectId.get(effectId)` and finds something
// realistic instead of nothing — so any intent class renders populated UI
// even when its real Provider.Read / Net.Fetch / Compute.Run path isn't
// wired yet.
//
// Determinism: every synthesized outcome is a pure function of
// (effect.type, effect.args, effect.effectId). Replays produce identical
// data, so receipts and audit logs stay stable.
//
// Composability: `withSynthFallback(handlers)` wraps an existing handlers
// map. Each wrapped handler runs the real handler first; only on
// failure/empty does the synthesizer fire. Real outcomes always win when
// they exist.
//
// Provenance: every synthesized outcome carries `synth: true` and a
// `synthReason` so reviewers can distinguish real-world results from
// fallbacks in the audit log.

import { sha256HexString } from "../../util/hash.js";
import { EffectStream, isStreamingEffectType } from "../effect-stream.js";

// Module-load time. Used by synthesizers so that all calls within a single
// process produce identical timestamps (so deterministic test assertions
// pass and replays stay stable across the same session).
const MODULE_LOAD_MS = Date.now();

function stringHash(s) {
  return Number.parseInt(sha256HexString(String(s || "")).slice(0, 8), 16) >>> 0;
}

function mulberry32(seed) {
  let t = seed >>> 0;
  return function () {
    t |= 0; t = (t + 0x6d2b79f5) | 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- Synth tables: resource-pattern → item shape ----------

const RESOURCE_SYNTHESIZERS = [
  // Friday family — movies, restaurants, route
  {
    match: /movies?\.(search|list)/i,
    synth: ({ rng, limit }) => synthMovies(rng, limit, 8)
  },
  {
    match: /restaurants?\.(search|list)/i,
    synth: ({ rng, limit }) => synthRestaurants(rng, limit, 10)
  },
  {
    match: /route\.eta|directions/i,
    synth: ({ rng }) => synthRoute(rng)
  },
  // News family — articles, stories, briefings
  {
    match: /(news\.)?(articles?|stories|headlines)/i,
    synth: ({ rng, limit }) => synthNewsArticles(rng, limit, 6)
  },
  // Weather family — forecast, conditions
  {
    match: /weather\.(forecast|conditions)|forecast/i,
    synth: ({ rng }) => synthWeatherForecast(rng)
  },
  // Captions / transcript
  {
    match: /caption|transcript|transcribe/i,
    synth: ({ rng, limit }) => synthCaptionTranscript(rng, limit, 12)
  },
  // Billsplit / receipt
  {
    match: /bill|receipt|split/i,
    synth: ({ rng, limit }) => synthBillSplit(rng, limit, 5)
  },
  // Commute / transit
  {
    match: /commute|transit|trip/i,
    synth: ({ rng, limit }) => synthCommuteRoutes(rng, limit, 4)
  },
  // Read-later / article
  {
    match: /readlater|article\.fetch|article\.parse/i,
    synth: ({ rng }) => synthReadlaterArticle(rng)
  },
  // Voicememo
  {
    match: /voicememo|memo/i,
    synth: ({ rng, limit }) => synthVoicememoActions(rng, limit, 5)
  },
  // Chat
  {
    match: /chat\.(thread|reply|context)/i,
    synth: ({ rng, limit }) => synthChatThread(rng, limit, 6)
  },
  // Calendar — match before "event" so "calendar.events" doesn't get
  // routed to the eventinvite synth.
  {
    match: /calendar|schedule\.events/i,
    synth: ({ rng, limit }) => synthCalendarEvents(rng, limit, 5)
  },
  // Eventinvite
  {
    match: /eventinvite|\binvitation\b|\binvite\b/i,
    synth: ({ rng, limit }) => synthEventInvite(rng, limit)
  },
  // Contacts
  {
    match: /contacts?/i,
    synth: ({ rng, limit }) => synthContacts(rng, limit, 8)
  },
  // Generic feed / list (last-resort)
  {
    match: /(feed|list|index|rss)/i,
    synth: ({ rng, limit }) => synthGenericList(rng, limit, 6)
  }
];

function pickSynth(resource) {
  const r = String(resource || "");
  for (const row of RESOURCE_SYNTHESIZERS) {
    if (row.match.test(r)) return row.synth;
  }
  return null;
}

// ---------- Per-family synthesizers ----------

const MOVIE_TITLES = ["The Quiet Hour", "Northern Lights", "Paper Trains", "Slow Tide", "Two Bridges", "Eleventh Hour", "Glass Garden", "Field Notes", "Lantern Walk", "Pilot Light"];
const RESTAURANT_NAMES = ["The Lantern", "Bramble & Vine", "Salt House", "Olive & Ember", "Riverstone Tavern", "Tinto Bistro", "Kindling", "Cardamom Court", "Northshore Pier", "Mercato 9"];
const NEWS_HEADLINES = [
  "Open-source AI lab announces interpretability breakthrough",
  "City council approves transit-only lane on bridge corridor",
  "Quarterly earnings beat expectations across consumer hardware",
  "Researchers publish protein-folding benchmark with 200K test cases",
  "New climate report flags accelerating coastal erosion",
  "Music festival returns with surprise headline lineup"
];
const NEWS_SOURCES = ["The Bridge Post", "Riverline", "Quanta Wire", "Northshore Daily", "Lantern Journal"];
const CONTACT_NAMES = ["Avery Chen", "Morgan Patel", "Rowan Diaz", "Sasha Kim", "Theo Park", "Imani Ross", "Jules Naka", "Kai Brennan"];
const CHAT_OPENERS = ["Hey, can we sync this afternoon?", "Pushed the fix — can you review?", "Friday plans?", "Got the receipt, splitting now", "Saw your news — congrats!", "Reschedule for tomorrow?"];
const VOICE_ACTIONS = ["Send the proposal to Avery", "Review last week's metrics", "Confirm dinner reservation for Friday", "Reply to the chat thread on roadmap", "Block 90 minutes for deep work tomorrow"];
const BILL_PEOPLE = ["You", "Avery", "Morgan", "Rowan", "Sasha", "Theo"];

export const SYNTH_FALLBACK_EFFECT_TYPES = Object.freeze([
  "Net.Fetch",
  "Auth.Token.Resolve",
  "Provider.Read",
  "Store.Read",
  "Store.Write",
  "Vault.Read",
  "Vault.Write",
  "Notify",
  "UI.Patch",
  "Compute.Run",
  "Pack.Build",
  "Pack.Import",
  "Share.Handoff",
  "Handoff.Typed",
  "Capture.Photo",
  "Capture.Audio",
  "File.Pick",
  "Location.Now",
  "File.Save",
  "Clipboard.Read",
  "Clipboard.Write",
  "Share.System",
  "Worker.Run",
  "Stream.Open",
  "Notify.System",
  "Sensor.Motion",
  "Sensor.Orientation",
  "Sensor.Magnetometer",
  "Sensor.Light",
  "Sensor.Battery",
  "Sensor.Network",
  "Sensor.Idle",
  "Bluetooth.Connect",
  "Bluetooth.Read",
  "Bluetooth.Write",
  "NFC.Read",
  "NFC.Write",
  "USB.Open",
  "Serial.Open",
  "HID.Open",
  "MIDI.Open",
  "Capture.Screen",
  "Capture.Video",
  "Capture.LiveFrames",
  "Capture.SpeechRecognize",
  "Capture.Continuous",
  "Codec.Encode",
  "Codec.Decode",
  "Speech.Speak",
  "Notify.Badge",
  "Vibrate.Pulse",
  "Display.Wake",
  "Display.Fullscreen",
  "Display.PictureInPicture",
  "Display.Orientation",
  "Directory.Pick",
  "Directory.Watch",
  "File.DragDrop",
  "File.Handle",
  "Auth.Passkey",
  "Auth.Credential",
  "Auth.Federated",
  "Pay.Request",
  "Contact.Pick",
  "Sync.Background",
  "Sync.Periodic",
  "Push.Subscribe",
  "Storage.Persist",
  "Storage.IndexedDB",
  "Storage.Cache",
  "Share.Target",
  "Protocol.Register",
  "Launch.Handle",
  "GPU.Run",
  "GL.Run",
  "WASM.Run",
  "NN.Run",
  "XR.Frame",
  "OffscreenRender",
  "Permission.Query",
  "Visibility.Watch",
  "Focus.Watch",
  "Stream.Subscribe",
  "Stream.Peer",
  "Stream.Broadcast",
  "Stream.Background"
]);

function nextFridayEveningMs() {
  const now = new Date();
  const day = now.getUTCDay();
  const daysUntilFri = (5 - day + 7) % 7 || 7;
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + daysUntilFri, 19, 0, 0, 0);
}

function shuffleSeeded(arr, rng) {
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function synthMovies(rng, limit, defaultLimit) {
  const n = Math.max(3, Math.min(MOVIE_TITLES.length, Number(limit) || defaultLimit));
  const baseMs = nextFridayEveningMs();
  const titles = shuffleSeeded(MOVIE_TITLES, rng).slice(0, n);
  return {
    items: titles.map((title, i) => ({
      id: `synth:movie:${stringHash(title).toString(16)}`,
      title,
      runtimeMinutes: 90 + Math.floor(rng() * 40),
      genres: [["drama","comedy","documentary","thriller","indie"][Math.floor(rng() * 5)]],
      rating: Number((4.0 + rng() * 0.7).toFixed(1)),
      theaterId: "synth:theater_downtown",
      showtimeIso: new Date(baseMs + i * 30 * 60 * 1000).toISOString()
    })),
    theaters: [
      { id: "synth:theater_downtown", name: "Downtown Screen" },
      { id: "synth:theater_riverside", name: "Riverside Cinema" }
    ],
    status: 200
  };
}

function synthRestaurants(rng, limit, defaultLimit) {
  const n = Math.max(4, Math.min(RESTAURANT_NAMES.length, Number(limit) || defaultLimit));
  const cuisines = ["italian", "japanese", "american", "mediterranean", "indian", "spanish", "vegetarian", "seafood"];
  const names = shuffleSeeded(RESTAURANT_NAMES, rng).slice(0, n);
  return {
    items: names.map((name, i) => ({
      id: `synth:rest:${stringHash(name).toString(16)}`,
      name,
      cuisine: cuisines[i % cuisines.length],
      priceTier: 1 + Math.floor(rng() * 3),
      rating: Number((4.0 + rng() * 0.7).toFixed(1)),
      avgDinnerMinutes: 60 + Math.floor(rng() * 40),
      lat: 37.78 + (rng() - 0.5) * 0.02,
      lon: -122.42 + (rng() - 0.5) * 0.02,
      rank: i + 1
    })),
    status: 200
  };
}

function synthRoute(rng) {
  const km = 1 + rng() * 5;
  const minutes = Math.max(3, Math.round((km / 30) * 60));
  return {
    routes: [{
      id: "synth:route:0",
      mode: "driving",
      distanceKm: Number(km.toFixed(2)),
      etaMinutes: minutes,
      polyline: [[37.7849, -122.4094], [37.7858, -122.4064]]
    }],
    status: 200
  };
}

function synthNewsArticles(rng, limit, defaultLimit) {
  const n = Math.max(3, Math.min(NEWS_HEADLINES.length, Number(limit) || defaultLimit));
  const headlines = shuffleSeeded(NEWS_HEADLINES, rng).slice(0, n);
  const baseMs = MODULE_LOAD_MS;
  return {
    items: headlines.map((headline, i) => ({
      id: `synth:news:${stringHash(headline).toString(16)}`,
      headline,
      summary: `${headline.split(" ").slice(0, 8).join(" ")}…`,
      source: NEWS_SOURCES[i % NEWS_SOURCES.length],
      publishedAtIso: new Date(baseMs - i * 45 * 60 * 1000).toISOString(),
      url: `https://example.local/news/${stringHash(headline).toString(16)}`
    })),
    status: 200
  };
}

function synthWeatherForecast(rng) {
  const baseMs = MODULE_LOAD_MS;
  const conditions = ["sunny", "partly cloudy", "overcast", "light rain", "windy"];
  return {
    forecast: Array.from({ length: 5 }, (_, i) => ({
      whenIso: new Date(baseMs + i * 60 * 60 * 1000).toISOString(),
      condition: conditions[Math.floor(rng() * conditions.length)],
      tempF: Math.round(58 + rng() * 20),
      precipChance: Number(rng().toFixed(2))
    })),
    status: 200
  };
}

function synthCaptionTranscript(rng, limit, defaultLimit) {
  const n = Math.max(4, Math.min(20, Number(limit) || defaultLimit));
  const lines = [
    "Welcome back to the show.",
    "Today we're talking about deterministic UI rendering.",
    "The key insight is that every primitive composes.",
    "If you let the model generate the tree, you get scalability.",
    "But hand-written components remain valuable as teacher data.",
    "Let's look at a concrete example.",
    "The bundle takes a CG node and outputs DOM.",
    "We can extract the structural shape as a UIGraph.",
    "That UIGraph becomes a training pair.",
    "Stack 7,000 of those and you have a real model.",
    "Now any intent class can render via the same pipeline.",
    "And the system improves with every render."
  ];
  return {
    items: lines.slice(0, n).map((text, i) => ({
      id: `synth:caption:${i}`,
      startMs: i * 4000,
      endMs: i * 4000 + Math.round(2500 + rng() * 1500),
      text
    })),
    status: 200
  };
}

function synthBillSplit(rng, limit, defaultLimit) {
  const n = Math.max(2, Math.min(6, Number(limit) || defaultLimit));
  const total = Math.round((40 + rng() * 80) * 100) / 100;
  const tip = Math.round(total * 0.18 * 100) / 100;
  const subtotal = Math.round((total + tip) * 100) / 100;
  const perPerson = Math.round((subtotal / n) * 100) / 100;
  const people = BILL_PEOPLE.slice(0, n);
  return {
    receipt: { subtotal: total, tip, total: subtotal, currency: "USD" },
    items: people.map((name, i) => ({
      id: `synth:split:${i}`,
      name,
      amount: perPerson,
      paid: i === 0
    })),
    status: 200
  };
}

function synthCommuteRoutes(rng, limit, defaultLimit) {
  const n = Math.max(2, Math.min(6, Number(limit) || defaultLimit));
  const modes = ["transit", "driving", "biking", "walking"];
  return {
    items: modes.slice(0, n).map((mode, i) => ({
      id: `synth:commute:${mode}`,
      mode,
      etaMinutes: Math.round(15 + rng() * 35),
      distanceKm: Number((2 + rng() * 6).toFixed(1)),
      legs: Math.max(1, Math.round(rng() * 3))
    })),
    status: 200
  };
}

function synthReadlaterArticle(rng) {
  const titles = [
    "How small models close the long tail",
    "Notes on caching learned outputs",
    "Designing for the 90% deterministic case",
    "Composing UIs from a fixed primitive alphabet"
  ];
  const idx = Math.floor(rng() * titles.length);
  const title = titles[idx];
  return {
    article: {
      id: `synth:article:${stringHash(title).toString(16)}`,
      title,
      author: "Lantern Editorial",
      excerpt: `${title} explores how systems trade off generality for reliability.`,
      readingTimeMinutes: 5 + Math.floor(rng() * 9),
      url: `https://example.local/articles/${stringHash(title).toString(16)}`
    },
    status: 200
  };
}

function synthVoicememoActions(rng, limit, defaultLimit) {
  const n = Math.max(2, Math.min(VOICE_ACTIONS.length, Number(limit) || defaultLimit));
  const items = shuffleSeeded(VOICE_ACTIONS, rng).slice(0, n);
  return {
    transcript: "I want to pull together a few action items from this week.",
    items: items.map((text, i) => ({
      id: `synth:action:${i}`,
      text,
      priority: ["low","med","high"][Math.floor(rng() * 3)],
      dueIso: new Date(MODULE_LOAD_MS + (i + 1) * 24 * 60 * 60 * 1000).toISOString()
    })),
    status: 200
  };
}

function synthChatThread(rng, limit, defaultLimit) {
  const n = Math.max(3, Math.min(CHAT_OPENERS.length, Number(limit) || defaultLimit));
  const baseMs = MODULE_LOAD_MS;
  return {
    items: CHAT_OPENERS.slice(0, n).map((text, i) => ({
      id: `synth:chat:${i}`,
      sender: i % 2 === 0 ? "them" : "you",
      text,
      atIso: new Date(baseMs - (n - i) * 5 * 60 * 1000).toISOString()
    })),
    status: 200
  };
}

function synthEventInvite(rng, limit) {
  const _ = Number(limit) || 1; // Unused but kept for signature parity
  return {
    invite: {
      id: `synth:invite:${Math.floor(rng() * 1e8).toString(16)}`,
      title: "Friday Night Mixer",
      description: "Casual dinner and a movie. RSVP by Wednesday.",
      whenIso: new Date(nextFridayEveningMs()).toISOString(),
      where: "The Lantern, 19th & Mission",
      capacity: 8,
      rsvped: 3
    },
    status: 200
  };
}

function synthCalendarEvents(rng, limit, defaultLimit) {
  const n = Math.max(2, Math.min(8, Number(limit) || defaultLimit));
  const titles = ["Standup", "1:1 with manager", "Design review", "Client demo", "Team lunch", "Roadmap planning", "Customer call"];
  const baseMs = MODULE_LOAD_MS;
  return {
    items: titles.slice(0, n).map((title, i) => ({
      id: `synth:event:${i}`,
      title,
      startIso: new Date(baseMs + i * 60 * 60 * 1000).toISOString(),
      endIso: new Date(baseMs + i * 60 * 60 * 1000 + 30 * 60 * 1000).toISOString(),
      attendees: 1 + Math.floor(rng() * 5)
    })),
    status: 200
  };
}

function synthContacts(rng, limit, defaultLimit) {
  const n = Math.max(3, Math.min(CONTACT_NAMES.length, Number(limit) || defaultLimit));
  const names = shuffleSeeded(CONTACT_NAMES, rng).slice(0, n);
  return {
    items: names.map((name, i) => ({
      id: `synth:contact:${i}`,
      displayName: name,
      email: `${name.toLowerCase().replace(/\s+/g, ".")}@example.local`,
      lastInteractedIso: new Date(MODULE_LOAD_MS - i * 24 * 60 * 60 * 1000).toISOString()
    })),
    status: 200
  };
}

function synthGenericList(rng, limit, defaultLimit) {
  const n = Math.max(3, Math.min(12, Number(limit) || defaultLimit));
  return {
    items: Array.from({ length: n }, (_, i) => ({
      id: `synth:item:${i}`,
      title: `Item ${i + 1}`,
      summary: `Synthesized item ${i + 1} for stand-in display.`,
      rank: i + 1
    })),
    status: 200
  };
}

function affordanceSummary(experienceGraph) {
  const rows = Array.isArray(experienceGraph?.affordances) ? experienceGraph.affordances : [];
  const primary = rows.find((row) => row?.primary) || rows[0] || null;
  return {
    primaryNodeId: primary?.nodeId ? String(primary.nodeId) : null,
    primaryKind: primary?.kind ? String(primary.kind) : null,
    count: rows.length,
    kinds: Array.from(new Set(rows.map((row) => String(row?.kind || "")).filter(Boolean))).sort()
  };
}

function withExperienceShape(body, { effect, experienceGraph }) {
  const resource = String(effect?.args?.resource || effect?.args?.opId || effect?.args?.url || effect?.type || "");
  const affordances = affordanceSummary(experienceGraph);
  return {
    ...body,
    resource,
    affordanceSummary: affordances,
    synth: true,
    synthReason: body.synthReason || "fallback:no_real_outcome"
  };
}

function synthStream(effect, experienceGraph) {
  const stream = new EffectStream({
    effectId: String(effect?.effectId || `synth_${stringHash(effect?.type).toString(16)}`),
    type: String(effect?.type || "Stream.Open")
  });
  stream.setMeta({
    synth: true,
    affordanceSummary: affordanceSummary(experienceGraph)
  });
  stream.emit({
    kind: "synth",
    at: new Date(MODULE_LOAD_MS).toISOString(),
    type: String(effect?.type || ""),
    affordanceSummary: affordanceSummary(experienceGraph)
  });
  return {
    ok: true,
    stream,
    synth: true,
    synthReason: "fallback:stream_synth"
  };
}

function genericEffectOutcome(effect, rng) {
  const type = String(effect?.type || "");
  const args = effect?.args || {};
  if (type.startsWith("Auth.") || type === "Permission.Query") {
    return { ok: true, granted: true, provider: args.provider || null, accountId: args.accountId || null, status: 200 };
  }
  if (type.startsWith("Vault.")) {
    return type.endsWith(".Read")
      ? { ok: true, value: null, status: 200 }
      : { ok: true, key: args.key || null, status: 200 };
  }
  if (type.startsWith("Pack.")) {
    return { ok: true, packId: args.packId || `synth:pack:${Math.floor(rng() * 1e6).toString(16)}`, status: 200 };
  }
  if (type.startsWith("Share.") || type === "Handoff.Typed") {
    return { ok: true, shared: true, target: args.target || args.contentTypeId || null, status: 200 };
  }
  if (type.startsWith("Capture.")) {
    return { ok: true, mime: type === "Capture.Audio" ? "audio/webm" : "image/png", bytes: 0, status: 200 };
  }
  if (type.startsWith("File.") || type.startsWith("Directory.")) {
    return { ok: true, handleId: `synth:file:${Math.floor(rng() * 1e6).toString(16)}`, name: args.name || null, status: 200 };
  }
  if (type.startsWith("Clipboard.")) {
    return type.endsWith(".Read")
      ? { ok: true, text: "", status: 200 }
      : { ok: true, written: true, status: 200 };
  }
  if (type === "Location.Now") {
    return { ok: true, coords: { latitude: 37.7749, longitude: -122.4194, accuracyMeters: 250 }, status: 200 };
  }
  if (type.startsWith("Notify.") || type === "Notify" || type.startsWith("Display.") || type.startsWith("Vibrate.") || type === "Speech.Speak") {
    return { ok: true, applied: true, status: 200 };
  }
  if (type.startsWith("Sensor.")) {
    return { ok: true, reading: { value: Number(rng().toFixed(3)) }, status: 200 };
  }
  if (type.startsWith("Bluetooth.") || type.startsWith("NFC.") || type.startsWith("USB.") || type.startsWith("Serial.") || type.startsWith("HID.") || type.startsWith("MIDI.")) {
    return { ok: true, deviceId: args.deviceId || `synth:device:${Math.floor(rng() * 1e6).toString(16)}`, status: 200 };
  }
  if (type.startsWith("Codec.")) {
    return { ok: true, mime: args.mime || null, status: 200 };
  }
  if (type.startsWith("GPU.") || type.startsWith("GL.") || type.startsWith("WASM.") || type.startsWith("NN.") || type === "Worker.Run" || type === "OffscreenRender") {
    return { ok: true, result: { score: Number(rng().toFixed(3)), items: [] }, status: 200 };
  }
  if (type.startsWith("XR.")) {
    return { ok: true, frame: { poseTracked: false }, status: 200 };
  }
  if (type.startsWith("Sync.") || type.startsWith("Push.") || type.startsWith("Storage.")) {
    return { ok: true, registered: true, status: 200 };
  }
  if (type === "Pay.Request") {
    return { ok: true, paymentId: `synth:pay:${Math.floor(rng() * 1e6).toString(16)}`, status: 200 };
  }
  if (type === "Contact.Pick") {
    return { ok: true, contacts: synthContacts(rng, 1, 1).items, status: 200 };
  }
  if (type === "Protocol.Register" || type === "Launch.Handle" || type === "Share.Target") {
    return { ok: true, registered: true, status: 200 };
  }
  return { ok: true, status: 200 };
}

// ---------- Main entry: synthesize an outcome for any effect ----------

export function synthesizeFallbackOutcome({ effect, experienceGraph = null } = {}) {
  if (!effect || typeof effect !== "object") return null;
  const seedMaterial = `${effect.type}|${JSON.stringify(effect.args || {})}|${effect.effectId || ""}`;
  const rng = mulberry32(stringHash(seedMaterial));
  if (isStreamingEffectType(effect.type)) {
    return synthStream(effect, experienceGraph);
  }

  switch (String(effect.type || "")) {
    case "Provider.Read": {
      const resource = String(effect?.args?.resource || "");
      const limit = effect?.args?.query?.limit;
      const synth = pickSynth(resource);
      const body = synth ? synth({ rng, limit }) : synthGenericList(rng, limit, 6);
      return withExperienceShape(body, { effect, experienceGraph });
    }
    case "Net.Fetch": {
      const url = String(effect?.args?.url || effect?.args?.urlTemplate || "");
      const synth = pickSynth(url);
      const limit = null;
      const body = synth ? synth({ rng, limit }) : synthGenericList(rng, null, 6);
      return withExperienceShape({
        text: JSON.stringify(body),
        items: Array.isArray(body.items) ? body.items : undefined,
        status: 200
      }, { effect, experienceGraph });
    }
    case "Store.Read":
      return withExperienceShape({ value: null, status: 200, synthReason: "fallback:store_empty" }, { effect, experienceGraph });
    case "Store.Write":
      return withExperienceShape({ ok: true, status: 200, namespace: effect?.args?.namespace || "synth", key: effect?.args?.key || "synth", synthReason: "fallback:store_synth" }, { effect, experienceGraph });
    case "Compute.Run":
      return withExperienceShape({ result: { score: Number(rng().toFixed(3)), items: [] }, status: 200, synthReason: "fallback:compute_synth" }, { effect, experienceGraph });
    case "UI.Patch":
      return withExperienceShape({ applied: true, status: 200, synthReason: "fallback:ui_synth" }, { effect, experienceGraph });
    case "Notify":
      return withExperienceShape({ applied: true, status: 200, synthReason: "fallback:notify_synth" }, { effect, experienceGraph });
    default:
      return withExperienceShape({
        ...genericEffectOutcome(effect, rng),
        synthReason: `fallback:generic_${effect.type}`
      }, { effect, experienceGraph });
  }
}

// ---------- Wrapper for the dispatcher's handlers map ----------

function isOutcomeUnusable(outcome) {
  if (outcome == null) return true;
  if (typeof outcome !== "object") return false;
  if (outcome.ok === false) return true;
  if (outcome.error) return true;
  // Empty Provider.Read / Net.Fetch outcomes mean we got a successful
  // round-trip but no usable content. Bundle layer treats that the same
  // as missing — synthesize so it at least renders something.
  if (Array.isArray(outcome.items) && outcome.items.length === 0
      && !outcome.text && !outcome.value && !outcome.routes && !outcome.forecast) {
    return true;
  }
  return false;
}

export function withSynthFallback(handlers, { onFallback = null } = {}) {
  if (!handlers || typeof handlers !== "object") {
    throw new Error("withSynthFallback: handlers map required");
  }
  const wrapped = {};
  for (const [type, handler] of Object.entries(handlers)) {
    wrapped[type] = wrapHandler(type, handler, onFallback);
  }
  // Also install fallbacks for effect types the dispatcher might receive
  // even though no real handler was registered. The dispatcher throws on
  // unknown types; wrapping pre-empts that for the common families.
  for (const type of SYNTH_FALLBACK_EFFECT_TYPES) {
    if (!wrapped[type]) wrapped[type] = wrapHandler(type, null, onFallback);
  }
  return wrapped;
}

function wrapHandler(type, realHandler, onFallback) {
  return async function synthFallbackWrapped(effect, ctx) {
    if (typeof realHandler === "function") {
      try {
        const out = await realHandler(effect, ctx);
        if (!isOutcomeUnusable(out)) return out;
        onFallback?.({ effectId: effect?.effectId, type, reason: "real_outcome_unusable" });
        return synthesizeFallbackOutcome({ effect, experienceGraph: ctx?.experienceGraph || null });
      } catch (err) {
        onFallback?.({ effectId: effect?.effectId, type, reason: "real_handler_threw", error: String(err?.message || err) });
        return synthesizeFallbackOutcome({ effect, experienceGraph: ctx?.experienceGraph || null });
      }
    }
    onFallback?.({ effectId: effect?.effectId, type, reason: "no_real_handler" });
    return synthesizeFallbackOutcome({ effect, experienceGraph: ctx?.experienceGraph || null });
  };
}

export { isOutcomeUnusable };
