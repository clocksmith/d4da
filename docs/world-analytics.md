# D4DA world analytics review

**Off.** The existing D4DA destination is GA4 stream G-8QPKEV06ZP in Firebase project d4da-21169. The local sender and consent controls are present but the fixed build constant COLLECTION_ENABLED is false. The old API remains a no-op. No SDK is loaded and no controls appear until the build is separately approved and activated; even then the provider loads only after consent. Both copies of the shim are byte-identical. No source changes here alter the deployed site.

One eligible world startup can generate one start and at most one terminal event through this contract after activation and opt-in:

- experience_start: experience_id=world.
- experience_ready: same ID, one time bucket (under_1s, 1_to_3s, 3_to_10s, 10s_or_more, or unknown), one renderer category (webgpu, fallback, or unknown). Means the startup promise resolved and registered its renderer and input, not a successfully painted frame or a downstream project's demo.
- experience_outcome: same ID and time bucket, with outcome=failed on the real startup failure path. Exception details are never passed.

The consent contract denies unset/denied consent, embedded contexts, GPC, disabled destination and unavailable storage; revocation or storage change invalidates the run. No pre-consent events are queued or backfilled. After consent, at most a start and terminal milestone can wait for the tag to load; revocation drops them. No device probes, links, URLs, content, IDs about people, or free text enter these events. Keep Firebase project and GA4 destination unchanged. The enabled build exposes Analytics preferences on the canonical d4da.com origin. A trusted grant or revocation reloads the page; on revoke the sender also immediately sets the documented GA disable flag and discards pending commands without a consent update. An unsuccessful storage write keeps the current page stopped but cannot promise persistence. The Google tag receives canonical site metadata, a requested empty referrer, and disabled initial pageviews/ad features, but Google may still collect pseudonymous identifiers, cookies, network or browser metadata. Enhanced Measurement can send history pageviews independently, so destination linking, Enhanced Measurement, retention and wire metadata require separately approved provider review. Keep the inert legacy shim if approval is withheld. Do not restore its retired device, URL, link or visibility tracking.

If authorized later, use a report in this existing property for readiness and failure per eligible start, separately reporting unobserved outcomes. Split readiness by time bucket and the coarse renderer enum. Do not deduce first-paint latency from initialization timing.

Mock proof: node --test tests/analytics-disabled.contract.mjs and node tests/world-analytics.smoke.mjs. The test browser runs on loopback, blocks service workers and non-loopback requests, and does not load a Google SDK. An enabled copy of the exact same source is served only for the loopback fixture; it substitutes only the test origin and build flag while the real shell and trusted consent buttons run. Mock requests are intercepted and never sent externally.

Rollback after a separately approved activation uses the pinned, exact off bytes and off reference restore below. Do not restore the legacy unconsented tag.

## Owner's read-only GA4 screen check

The owner reported that the d4da-21169 web stream d4da (14626689892 / G-8QPKEV06ZP) was active in the preceding 48 hours. Enhanced Measurement was off (standard page views listed), email redaction was active, URL query-key redaction was inactive, and there were zero connected site tags. The consent screen reported Good/no issues while analytics and advertising consent signals were inactive. This is an owner-reported point-in-time console observation, not evidence of opt-in, a verified payload, or authorization to activate the local code. No provider configuration was changed.

The local read-only consentStatus() values are off, awaiting_consent, blocked, and allowed; it makes no provider request.

## Deployed artifact and cutover

First-party production bytes fetched as inert HTTPS text on December 21, 2026. They matched these three source files at c7a893891dcbd34ffcb8739cea1f2d2fd175fc9a; no complete deployment commit was inferred.

| Path | Served SHA-256 | Pre-pin staged SHA-256 |
| --- | --- | --- |
| / | e5c4f54e420d55b20e49667acaf7b48f465cacecb540dd5003ec6f2a60bc5358 | 952b13b7efcb370f6f38cbfb6e5f7e7e3bf57d8a88af9e3dae73f6b384a3097c |
| /js/d4da-analytics.js | 61bfd0f9ee37dfc9ff986a4dc8d22ac301f3342e6bc06eb437513a5b5a17d797 | ef0648ef09171a1601172997f4cb259f2a4ac1b4ef71476f9da3b8a0948629ff |
| /js/simulatte-world.js | 5b67be951ab1f7ed4c8ef370a5d79a593584239d8f7b87f18eb5628a341e3a8a | 6fea77dd1ccfee52638fcdf04f6eaa78a4cee7bc7e2bad2738c1521ce83422a2 |

Firebase project d4da-21169, Hosting target world → site d4da-21169, publishing sites/d4da-com. This is not the app or simulatteRedirect target. The legacy script is referenced by /, /reploid/, /agents/, /data/, /infra/, /research/, /systems/, and /c/. It initializes the provider, supplies current page URL/path and title, detailed device and WebGPU profiles, and outbound URL/link text. The staged disabled script would pause all of those legacy events on the affected surfaces without changing their product behavior. When separately approved and enabled, only D4DA World startup milestones return; other surfaces still do not send via this adapter.

Rollback uses the staged-off artifact, not a rollback to the currently live legacy sender. The off artifact and all eight cache-safe references are pinned below. The live /js/d4da-analytics.js response advertises max-age=3600; the homepage and world bootstrap revalidate. A new immutable versioned script URI replaces the cache key on revalidated HTML; the old URI also revalidates after updating Hosting. A deployment cannot instantly stop already-open documents. Consent withdrawal disables the sender in that document; it does not recall already attempted requests or erase historical data.

No readable official Google-tag response body was found in the reviewed local source and retained audit artifacts. Eighteen historical records contain URL/size/status/SHA metadata, not executable bytes. No official asset was fetched for this review. Intercepted mock events verify app-side controls, not actual automatic fields from Google's runtime.

## Scoped disabled release and rollback runbook

- Candidate manifest: Firebase project **d4da-21169**, Hosting target **world**, web root **sites/d4da-com**. Never deploy **app**, **simulatteRedirect**, or other products for this change.
- Off file: **sites/d4da-com/js/d4da-analytics-off.ef0648ef09171a16.js**. SHA-256 **ef0648ef09171a1601172997f4cb259f2a4ac1b4ef71476f9da3b8a0948629ff**. Integrity **sha256-7wZI7wkXGhYBFymX9MslnypKwbTvcUdvnaO4oJSGKf8=**. It is immutable; future enabled builds must use a different digest URL and integrity, never replace these bytes. Keep the generic old path permanently disabled.
- Review only the world Cache-Control additions in firebase.json and the asset changes under sites/d4da-com: index.html; agents/index.html; c/index.html; data/index.html; infra/index.html; reploid/index.html; research/index.html; systems/index.html; js/d4da-analytics.js; js/simulatte-world.js; and the off file. The duplicate public/js analytics source, tests and docs are not served by this Hosting target.
- Before any authorized release, stage against a reviewed baseline for the entire world Hosting root in an isolated checkout. Match the exact approved changes and verify no unrelated content, credentials, generated bytes, or other targets are staged. The three verified live asset hashes do not prove the rest of the deployed baseline. Do not run the broad deploy/build scripts for this scoped change. Run node --test tests/analytics-disabled.contract.mjs, node tests/world-analytics.smoke.mjs, and node tests/world-analytics-cache.smoke.mjs. Record the exact reviewed artifact and affected route/body hashes.
- **Only after separate owner approval**, publish the reviewed disabled artifact with Firebase Hosting target world only. Post-release, retrieve the eight route HTML files and both analytics files as inert first-party bytes, compare their pin, integrity and headers, and verify disabled status in a network-blocked fresh and warm browser. The local cache fixture checks the configured policy, not Firebase CDN behavior.
- **Rollback/off after an enabled release:** restore the eight HTML references and integrity to that same off filename, revalidate HTML, keep the generic path off, and publish the scoped off overlay on the then-current approved world baseline, retaining unrelated world changes. Do not use an old full-site release rollback blindly; in particular the pre-cutover release is not an off release. An open enabled document or a browser still holding previously cached legacy HTML can continue until navigation/revalidation or consent withdrawal; no retroactive stop or data deletion is claimed.
