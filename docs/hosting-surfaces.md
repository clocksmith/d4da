# Hosting surfaces

This repo owns two public web surfaces plus one legacy redirect.

## Firebase projects and targets

### `binesc`

- host: `data.d4da.com`
- Firebase target: `app`
- Firebase project alias: `app`
- owner/billing: D4DA Google Workspace / D4DA billing account
- public root: `dist/`
- config source: [firebase.json](../firebase.json)

This is the product app surface. `dist/` is built from the application source
tree plus assets copied from `public/`.

Primary URL map:

- `/` -> `apps/main/index.html`
- `/dash/**` -> `apps/dash/index.html`
- `/bench/**` -> `apps/bench/index.html`
- `/d4da/**` -> `apps/d4da/index.html`
- `/assets/*` -> built JS/CSS chunks
- `/api/room-network` -> `d4da-room-source` Cloud Run service, `us-central1`
- `/api/room-sources/{eia-storage,fed-rate,wti,eur-usd,weather,ai-attention,bitcoin-attention}` -> the same fixed-source service (seven exact paths)
- `/api/release-receipts` (`/public-key`, `/<16-hex>`) -> authoritative server-clock pre-release call receipts (canonical `America/New_York` cutoff verification, ECDSA P-256 signature)
- `/api/vintages/eia-natgas` (`/capture`) -> immutable point-in-time EIA vintage archive served from the same `d4da-room-source` service
- `/duckdb/*` -> DuckDB workers and wasm copied from `public/duckdb/`
- `/test.html`, `/tests.html`, `/e2e-*.html`, `/404.html`, `/favicon.svg`

Notes:

- The app may also serve `/data/*` files if the app build places them under
  `dist/`. This namespace belongs to the product app.
- World-site assets must not be copied into `public/`, because that would blur
  the app namespace with the brochure/world namespace.

### Room service and TURN deployment

One exact regex rewrite covers signaling and the seven source API paths before the app fallback and uses
`pinTag: true`. Keeping one entry for their shared service avoids concurrent
Cloud Run tag updates from duplicate rewrites; the existing signaling and EIA routes remain compatible.
`server/room-source-server.mjs` owns both signed connection signaling/expiring
TURN credentials and the seven fixed public starter-source requests. It accepts no arbitrary source
URL. `npm run source:start` starts the HTTP service with Node 22, default port
8080; `PORT` overrides it. Vite supplies these same handlers in dev and preview.
The earlier WebSocket server remains a separate legacy-explorer interface.

The source allowlist derives from `src/rooms/source-requests.ts` and the compiled
starter catalog. Queries, caller URLs, extra paths, non-GET requests, cross-origin
redirects, oversized bodies and HTML responses are rejected. Each source has one
coalesced origin request and a five-minute memory cache; this is polling of public
releases, not exchange streaming. Responses retain exact bytes and identify the
requested URL, retrieval time, completed-period cutoff and digest. Rooms verify
those receipts and publisher schemas before publishing immutable revisions.
The service package includes this catalog and request implementation.

`npm run build:room-service` copies an explicit, hashed allowlist to
`artifacts/forecast-rooms/room-service-package/`. That package contains no npm
dependencies, signing keys or relay credentials. It includes the exact retained
Reploid issuer and its license/provenance. The deployed image, runtime permissions
and public routes require their own verification after deployment.

The relay runs separately on a host exposing its actual TURN listeners and relay
port range. `npm run turn:start -- --check` validates configuration without starting
it; `npm run turn:start` starts installed coturn and removes its private temporary
configuration on exit. Required server environment:

| Setting | Purpose |
| --- | --- |
| `D4DA_TURN_HOST` | Public relay hostname matching the certificate |
| `D4DA_TURN_SHARED_SECRET` | 32–256-character secret supplied by the operator's secret store, never a browser setting |
| `D4DA_TURN_CERT_FILE`, `D4DA_TURN_KEY_FILE` | Current matching TLS certificate chain and private key |
| `D4DA_TURN_LISTENING_IP`, `D4DA_TURN_RELAY_IP`, `D4DA_TURN_PUBLIC_IP` | Optional explicit address mapping for the actual host |
| `D4DA_TURN_PORT`, `D4DA_TURN_TLS_PORT` | Defaults: UDP/TCP 3478 and TLS/TCP 443 |
| `D4DA_TURN_MIN_PORT`, `D4DA_TURN_MAX_PORT` | Default relay allocation range: 49160–49359 |
| `D4DA_TURN_ALLOW_SELF_RELAY` | Optional `1` for the exact NATed IPv4 relay address, only with a host firewall restricting that exception to UDP allocation ports |
| `D4DA_TURNSERVER` | Explicit coturn executable; the dedicated VM selects `/opt/d4da-turn/coturn/4.17.2/bin/turnserver` |

The launcher validates certificate hostname, lifetime and key match. Its default
quotas are eight allocations per TURN username, 128 total, 1,000,000 bytes/second
per session and 50,000,000 bytes/second overall. Optional quota settings are in
`scripts/run-room-turn.mjs`. Coturn reserves `max-bps` from `bps-capacity` per
allocation; these bandwidth settings therefore admit 50 concurrent full-bandwidth
allocations, even though the separate allocation-count ceiling is 128. Multiple
interfaces, transports and overlapping ICE generations consume allocations.
Retain quota error 486 and retry behavior; the count ceiling is not demonstrated
room capacity. It denies private/loopback peer address ranges and
multicast; it does not enable the local harness's loopback test exception. The
supervisor/operator owns certificate renewal, process restart, firewall rules,
public DNS, secrets and bandwidth spending. A certificate passing the local
launcher is not proof that browsers trust its public chain.

The dedicated deployment is `d4da-turn` in `binesc`, zone `us-central1-a`, with
reserved IPv4 `34.134.127.183` and `turn.d4da.com` (A-record TTL 3,600 seconds).
`D4DA_TURN_HOST=turn.d4da.com npm run provision:turn` creates the dedicated VPC,
subnet, ingress rules, VM, runtime identity and pinned Secret Manager version.
It grants that identity secret access and log-writing permission. Existing
resources are reused; the command does not reconcile changed VM metadata.
For an intentional launcher/startup update, use the same repository files:

~~~sh
gcloud compute instances add-metadata d4da-turn --project=binesc --zone=us-central1-a \
  --metadata-from-file=startup-script=scripts/room-turn-startup.sh,d4da-turn-launcher=scripts/run-room-turn.mjs,d4da-turn-installer=scripts/install-room-turn.sh
gcloud compute ssh d4da-turn --project=binesc --zone=us-central1-a --tunnel-through-iap \
  --command='sudo bash -c "curl --fail --silent --show-error -H \"Metadata-Flavor: Google\" http://metadata.google.internal/computeMetadata/v1/instance/attributes/startup-script -o /opt/d4da-turn/startup.sh && bash /opt/d4da-turn/startup.sh"'
~~~

Direct execution propagates startup failures. The metadata runner returned zero
for a retained failed build, so its exit code alone must not establish an upgrade.
The installer verifies the pinned upstream archive, runs `make check` and the
upstream unit tests, installs to a versioned prefix, and records source/binary
hashes, compiler, libraries and the fetched test dependency commit. Verify the
running process executable against that receipt after startup; installation alone
does not establish which binary systemd runs. Its private temporary configuration
is visible to a root inspection through `/proc/<coturn-pid>/root/tmp/`, because
the unit enables `PrivateTmp`. Never retain its shared-secret line.

The dedicated relay now runs 4.17.2. Debian 12's retained 4.6.1 package supplies
the Unix identity but is not the selected executable. The versioned upstream
installation addresses [CVE-2026-73215](https://security-tracker.debian.org/tracker/CVE-2026-73215);
the original vulnerable deployment and failed upgrade attempt remain evidence.
The earlier 10,000,000-byte session allowance admitted only five allocations and
exhausted a later public TCP attempt. Reducing that allowance preserves the
50,000,000-byte aggregate ceiling and allocation-count limits while trading peak
per-session speed for connection headroom. This is distinct from the patched
port-exhaustion defect; the TCP failure remains retained.

The startup script obtains the pinned secret through the VM identity, waits for
DNS to match its reserved address, obtains a publicly trusted certificate, and
installs certbot renewal and supervised coturn. Port 80 serves certificate
challenges; 3478 serves UDP/TCP; 443 serves TLS; UDP 49160–49359 serves allocations.
SSH ingress is restricted to IAP. The shared secret and TLS private key never
enter the application build or command arguments.

Coturn translates same-host public relay destinations to its private address
before checking permissions, as described in its [upstream report](https://github.com/coturn/coturn/issues/584).
The original private-range rule rejected this real application path. The VM
now allows only its own relay address in coturn and requires
`d4da-turn-firewall.service` before starting the relay. Its nftables rule limits
traffic from the relay's Unix identity to that address's UDP allocation ports;
SSH, DNS and the TURN control listener remain unavailable through the exception.
The firewall replaces only its own table. Other private peer ranges stay denied.
The retained host probe verifies blocked TCP 22 and UDP 3478, separately from
successful application transfers. Do not enable the exception on another host
without equivalent port restrictions.

After an operating relay is available, prepare the room service with these
non-secret deployment settings:

| Setting | Purpose |
| --- | --- |
| `D4DA_TURN_HOST` | That same relay hostname |
| `D4DA_TURN_URLS` | Comma-separated, explicitly operating `turn:host:port?transport=udp`, `turn:host:port?transport=tcp` and/or `turns:host:port?transport=tcp` URLs |
| `D4DA_TURN_SECRET_RESOURCE` | Existing Secret Manager secret name or resource path |
| `D4DA_TURN_SECRET_VERSION` | Exact numeric version containing the matching shared secret |
| `D4DA_RECEIPT_KEY_SECRET`, `D4DA_RECEIPT_KEY_VERSION` | Secret Manager ECDSA P-256 PKCS#8 private key PEM mounted as `D4DA_RECEIPT_KEY_PEM` (required on Cloud Run unless `D4DA_RECEIPT_ALLOW_EPHEMERAL=1`) |
| `D4DA_RECEIPT_RETIRED_PUBKEYS` | Optional comma-separated or JSON array of retired base64 SPKI public keys kept verifiable after key rotation |
| `D4DA_FIRESTORE_PROJECT` | GCP project ID (e.g. `binesc`) enabling durable Firestore REST persistence for receipts and captured EIA vintages |
| `D4DA_CAPTURE_TOKEN_SECRET`, `D4DA_CAPTURE_TOKEN_VERSION` | Optional Secret Manager bearer token protecting `POST /api/vintages/eia-natgas/capture` for Cloud Scheduler |

Scheduled capture: configure a Cloud Scheduler HTTP `POST` job to `https://data.d4da.com/api/vintages/eia-natgas/capture` in `America/New_York` (`31 10 * * 3,4` to cover regular Thursday 10:31 AM ET releases and Wednesday holiday shifts) with `X-D4DA-Capture-Token` matching `D4DA_CAPTURE_TOKEN`.

`npm run deploy:source -- --check` prints the reviewed command without publishing.
`npm run deploy:source` packages and deploys `d4da-room-source` in `binesc`, region
`us-central1`, using the secret reference rather than secret bytes in arguments.
The runtime service identity needs access to that version. Existing unrelated
environment settings are preserved. Cloud Run, source build and artifact storage
must already be available in the target project. The configured maximum is one
instance because signaling mailboxes are in memory; there is no distributed
mailbox or durable delivery claim. Browser outboxes retry within their leases.

The deployment selects `d4da-room-source@binesc.iam.gserviceaccount.com`, a
dedicated runtime identity with access only to the required TURN secret.
`D4DA_ROOM_SERVICE_ACCOUNT` may name another dedicated identity in `binesc`.
Public invocation uses Cloud Run's service-specific `--no-invoker-iam-check`
setting; it does not add an `allUsers` IAM binding or change organization policy.
This is the [documented public-service path](https://docs.cloud.google.com/run/docs/authenticating/public)
under domain-restricted sharing. The room endpoint still requires its canonical
signed requests, expiries, replay checks and budgets; the source endpoints remain
fixed, bounded public requests. Capture both runtime access and application
rejections in the deployment evidence.

`npm run deploy:app` builds the app, deploys that service, then publishes only
the `app` Hosting target. `deploy:world` retains its separate route/sync contract.
The September 6 deployment published `data.d4da.com`, its signed room service
and the dedicated relay. [STATUS](STATUS.md) records exact revisions, retained
failures and the limits of the public browser checks.

After publication, verify signaling and all seven source routes return their expected bounded protocol
responses instead of the SPA, then retain a forced-relay transfer with origin
retrieval blocked, accepted artifact digests and actual selected-candidate stats.
Separate network/operator and physical-phone cases must identify their topology.
Do not promote the local loopback evidence into those deployment claims.

Use `npm run qualify:rooms:network -- --origin=https://data.d4da.com` for the
public Chrome episode, and add `--tcp` for TURN/TCP. This verifies every served
distribution file, both API routes, automatic signed signaling, origin-disabled
Pack custody, simultaneous ICE restart and page freeze/resume. The diagnostic
filters the server-issued ICE URLs to the selected transport without replacing
their endpoints or credentials. It never restarts the shared public relay.
Browser contexts still run on one machine; physical phones and independently
operated browser networks are separate cases. A plain TCP listener on port 443
is not TLS and must not be advertised as `turns:`.

Add `--tls` to require TURN/TLS and `--interrupt-transfer` to cancel and resume
a partial Pack transfer. `--build-receipt=PATH` pins an archived build receipt
when local development has produced a newer build; both its source identity and
all output hashes must match the published release. It does not relax the
browser's certificate verification or replace server-issued relay credentials.
`npm run qualify:rooms:service` checks the actual public source and signed API
rejections. `npm run qualify:rooms:credentials -- --tls` allocates, waits for the
real credential expiry, requires rejection, then allocates with fresh credentials.
`--allocation-only` is a narrower diagnostic and makes no expiry or application
transfer claim. All attempts, including failures, receive separate receipts.

`--all-transports` leaves the issued application RTC configuration unchanged and
records the selected relay protocol. `--restart-public-relay` is an explicit
operator fault-injection option restricted to `https://data.d4da.com` with
recovery enabled. It stops the dedicated relay, waits for native ICE failure,
starts it, and requires automatic room recovery and later accepted updates.
It requires the operator's existing IAP/cloud authority and affects every relay
user. A remote systemd watchdog restores service after 180 seconds if the harness
disappears; normal completion and failure cleanup restore it sooner. The report
retains the actual stop/start commands and distinguishes this case from ordinary
browser reconnect. Run transport qualifications serially to avoid adding
unrelated allocations to the measured episode.

### `d4da-21169`

- host: `d4da.com`
- Firebase target: `world`
- Firebase project alias: `default`, `world`
- public root: `sites/d4da-com/`
- config source: [firebase.json](../firebase.json)

This is the static world / systems surface.

Primary URL map:

- `/` -> `index.html`
- `/agents` -> `agents/index.html`
- `/systems` -> `systems/index.html`
- `/research` -> `research/index.html`
- `/infra` -> `infra/index.html`
- `/c` -> `c/index.html`
- `/doe` and `/doe/` -> 301 redirect to the Doe component overview at
  `https://github.com/clocksmith/fawn/tree/main/runtime`
- `/doe/:path*` -> preserve legacy GPU-demo suffixes on `https://canvascontext.com/`
- `/doppler`, `/doppler/`, `/doppler/index.html`, `/doppler/demo` and `/doppler/demo/` -> 302
  redirect to `/observatory/`, Doppler's one front page (`2400bbdc`). The Observatory header
  says what Doppler is and gives the `dopplerx` install command.
- `/doppler/*` -> hosted Doppler demo/runtime/catalog assets
- `/doppler/atlas` -> `doppler/atlas/index.html` (Firebase adds the trailing slash), the
  Doppler model atlas: weight counts, formats, load paths and pipelines read from
  Doppler's code and manifests at the commit stamped on the page
- `/bench` -> `bench/index.html`, Bench Explorer over Doppler, Doe and Reploid
  evidence. Its assets and data use relative URLs, so it needs the trailing slash.
  Firebase adds it for directory indexes; an explicit `/bench` -> `/bench/`
  redirect loops, because redirect matching ignores the trailing slash.
- `/observatory` -> `observatory/index.html` (Firebase adds the trailing slash), the
  Doppler Observatory prototype. Its front page is the Doppler demo's own page, composed
  from `doppler/demo/index.html` and loading the demo's modules from `/doppler/demo/`,
  with the Observatory's run identity added; the owner chose on 2026-11-10 to make that
  the front page. Beside it are `benchmark.html`, `explore.html` and `compare.html`. It
  is a temporary testing route while a domain is chosen. Its pages ask search engines
  not to index them, load no analytics, install no offline worker and upload nothing.
  Its pages, scripts, styles and config files are served `no-cache` (revalidated on
  every request), because they change together and an hour-old script beside a new
  page breaks the page; the runtime preview's files keep the default caching.
  `/observatory/runtime-preview/*` is a preview copy of the Doppler runtime that the
  pages load only when a visitor turns its switch on and picks it. It is not the
  runtime behind `/doppler/`, which this route leaves untouched.
- `/dream` -> `dream/index.html`
- `/grid` -> `grid/index.html` (legacy Grid compatibility surface)
- `/reploid` -> `reploid/index.html`
- `/data` -> `data/index.html`
- static assets under `/assets/*`, `/js/*`, `/styles/*`, `/system/*`, `/src/*`, `/favicon.svg`

Notes:

- `/data/` on `d4da.com` is a world-site route, not the product app.
- The world surface explicitly links the live product to `https://data.d4da.com`.

### `simulatte-redirect`

- Firebase target: `simulatteRedirect`
- public root: `sites/simulatte-redirect/`
- status: legacy target retained in config, not deployed by `npm run deploy:world`
- behavior: redirects everything to `https://d4da.com` if deployed manually

The active D4DA world route links Simulatte externally at `https://simulatte.world`.
D4DA should not redeploy this redirect while Simulatte owns that domain.

## Crawler and language-model files

Owner decision (2026-12-07): public sites are open to all crawlers, AI crawlers
included. `scripts/build-discoverability.mjs` owns these files:

- `--target=world` writes `sites/d4da-com/robots.txt`, `sitemap.xml` and `llms.txt`,
  and a marked head block (description, canonical, Open Graph, JSON-LD) plus a
  `<noscript>` text block in the world-owned pages. Copy comes from
  `js/d4da-route-config.js`, `js/d4da-about-view.js` and the pages. Synced copies
  (`doppler/`, `observatory/`, `bench/`, `dream/`, `grid/`) are read, never edited.
  The sitemap lists every served HTML page except noindex, meta-refresh, redirected
  and non-self-canonical pages and the reasoned exclusions in the script; `lastmod`
  comes from git. `deploy:world` regenerates; `npm run check:world:discover` fails on drift.
- `--target=app --out=dist` is run by `npm run build` and emits the app's three
  files into `dist/`; its robots file disallows `/api/`.

## Asset ownership

### Product app assets

Owned by the app build and `public/`:

- DuckDB wasm and workers
- test fixtures and standalone test pages
- built application entrypoints under `dist/apps/*`
- built chunks under `dist/assets/*`

### World-site assets

Owned by `sites/d4da-com/`:

- world shell HTML and route pages
- world sprites and media assets under `assets/`
- shared JS and CSS for the world renderer
- the hosted Cerebras deck under `c/`
- the hosted `doe/` static surface, including:
  - `doe/fawn-start.html`
  - `doe/fawn-heavy-particles.html`
  - `doe/fawn-magnetic-fluids.html`
  - `doe/fawn-prismatic-fluids.html`
- the hosted `doppler/` static surface, including:
  - `doppler/index.html`
  - `doppler/demo/*`
  - `doppler/benchmarks/vendors/**/*`
  - `doppler/models/catalog.json`
  - `doppler/src/*`
  - `doppler/LICENSE`
  - `doppler/NOTICE`
  - `doppler/atlas/index.html`, a standalone generated page. `sync-world-doppler`
    resets only its runtime and demo paths, so the atlas survives Doppler syncs;
    it is replaced by regenerating it, not by the Doppler sync.
- the hosted `bench/` static surface: Bench Explorer copied from the built
  `../hatch/bench-explorer/public/` by `npm run sync:world:bench` (pinned in
  `scripts/hosting-pins/bench.json`; `--check` verifies the hosted copy). Build it
  first with `npm run check` in `hatch/bench-explorer`. It is not part of
  `deploy:world`, because hatch is a private sibling checkout; `deploy:world`
  republishes the committed copy. The sync refuses machine names, tailnet
  addresses and home paths. The d4da analytics script is not loaded on
  `/bench/` or `/doppler/atlas/`.
- The hosted `observatory/` pages come from Doppler's `observatory/` directory.
  D4DA's `scripts/sync-world-observatory.mjs` copies its explicit public file list,
  builds the offline shell against the hosted Doppler demo and records the preview
  runtime's commit in `observatory/runtime-preview/release.json`. Sync the demo first.
  The normal world deploy publishes the committed Observatory copy.
  To reproduce it, use the two revisions in `scripts/hosting-pins/observatory.json`.
  Point `OBSERVATORY_WORLD_SOURCE` at the page revision's `observatory/` directory and
  `DOPPLER_WORLD_SOURCE` at the runtime revision's checkout, then run
  `npm run check:world:observatory`. To adopt new sources, run
  `npm run sync:world:observatory -- --update-pin` with those same source paths.
- the hosted `dream/` static surface, including:
  - `dream/index.html`
  - `dream/app/*`
  - `dream/core/*`
  - `dream/adapters/*`
  - Plasma browser modules copied from `../plasma/` under `dream/vendor/plasma/`
  - runtime asset subsets under `dream/assets/*`
  - selected non-HF model artifacts under `dream/assets/models/*`
- the hosted `grid/` legacy compatibility surface, including:
  - `grid/index.html`
  - the Grid WebGPU scene engine synced from `../256one/public/labs/grid/`
  - Plasma browser modules under `grid/vendor/plasma/`

These assets do not belong in the app's `public/` folder. The world site's
hosted extension surfaces are refreshed by explicit sync steps wired into
`npm run deploy:world`.

## Doppler hosting

The canonical demo is https://d4da.com/doppler/. D4DA serves it directly from
`sites/d4da-com/doppler/` using the existing `world` target and project
`d4da-21169`. Doppler's hosting scripts delegate here. There is no redirect
from `/doppler` to a separate domain and no new DNS record is required.
`/doppler/release.json` identifies the upstream source commit and sync recipe
hash. The PWA launches at `/doppler/`, and its worker covers that exact scope.
D4DA's application and other world routes retain their existing ownership.
The old Doe routes redirect to CanvasContext.

## Fawn GPU-demo hosting

D4DA owns the unified CanvasContext artwork at https://canvascontext.com/ through
`firebase.fawn.json`, using site and project `canvascontext-9da05`. Doppler must
not deploy to that site. `npm run build:fawn` packages the demo source allowlist
from `../fawn/browser/chromium/resources/` into ignored `.fawn-hosting/` and
serves the unified Flow → Wave → Particles cycle (`fawn-cycle.html`) at the root.
The cycle imports canonical readable shader modules directly. Legacy demo URLs
rewrite to the one packaged index page; no duplicate HTML or generated shader
bundle is maintained. Active standalone workload fixtures live only under
`../fawn/bench/browser/fixtures/fawn/` and are excluded from hosting. The shared parcels preserve positions and material across effect
changes; logo formation moves parcels rather than shrinking a textured sheet.
The Scene menu offers DreamVision as a manual mode. It suspends the Cycle
simulation and runs the gravity previews on a separate WebGPU device. Both
packages include the same Dreamvision source, renderer, and license. The
standalone Dreamvision URL remains available. No model assets are copied.
`/release.json` identifies the D4DA and Fawn source commits. The source checkout
is `../fawn/`; its canonical repository is
`https://github.com/clocksmith/fawn`. These artwork pages are separate from the
Fawn workspace service and do not establish Doe GPU ownership or qualification.

Use `npm run preview:fawn` to deploy the isolated preview, then run
`FAWN_HOSTING_ORIGIN=<preview-origin> node tests/fawn-hosting-smoke.mjs`.
After browser checks, `FAWN_VERIFY_ORIGIN=<preview-origin> npm run test:fawn:bytes`
compares every served file with the existing `.fawn-hosting/` package. Set
`FAWN_VERIFY_OUTPUT` to an ignored run path when retaining a local receipt.
This read-only check does not rebuild or deploy.
The browser smoke check exercises the published rendering pages, footer settings,
Pause/Resume, Restart animation, keyboard shortcuts, reduced-motion startup,
and Dreamvision preview and apply. It also checks that old Doppler workers and
shell caches retire without deleting model caches,
OPFS, or local storage. `npm run deploy:fawn` publishes the checked surface.
Legacy Mandate redirects still point to m3t4.ai. Old Doppler demo/runtime/catalog
URLs preserve their paths under d4da.com/doppler/; `/demo/sw.js` remains local as
a retiring worker because browser worker updates cannot follow redirects.

Publish the checked D4DA world surface first and verify `/doppler/`, then
publish Fawn with `npm run deploy:fawn` and update the 256.one project links.
Both use existing domains and certificates. For this route migration,
`npm run sync:world:doppler -- --doppler-only` refreshes the owned Doppler
surface without refreshing unrelated sibling copies. Run the world contract,
publication hygiene, and hosted browser checks before publishing with
`firebase deploy --only hosting:world --project d4da-21169`. Ordinary complete
world refreshes continue to use `npm run deploy:world`.

## Doppler world sync

The `d4da.com/doppler` surface uses a world-site wrapper page plus a synced copy
of the latest static Doppler assets from the sibling `../doppler` repo.

- wrapper page owned here: `sites/d4da-com/doppler/index.html`
- synced from `../doppler` on every `npm run deploy:world`:
  - `demo/` -> `sites/d4da-com/doppler/demo/`
  - `src/` -> `sites/d4da-com/doppler/src/`
  - `benchmarks/vendors/` -> `sites/d4da-com/doppler/benchmarks/vendors/`
  - `models/catalog.json` -> `sites/d4da-com/doppler/models/catalog.json`
  - `LICENSE` and `NOTICE`

The sync script excludes hidden files and the `demo/archive/` folder so
repo-local Firebase state and old demo snapshots do not leak into the world
deploy surface.

For a demo UI change, `npm run sync:world:doppler -- --demo-only` refreshes the
demo and wrapper while retaining the hosted runtime, catalog, benchmarks and Doe.
It resolves the updated module graph against that retained runtime and regenerates
the shell manifest and byte budget from the actual hosted files. Missing imports
fail the refresh. Run `npm run check:world:doppler` and the demo browser contract
against `/doppler/` before publication. This command does not deploy; the normal
world deployment still performs the full sibling synchronization above.

## Doe world sync

Public `/doe` routes redirect to CanvasContext, preserving deep filenames.
The obsolete world copy and its sync step are removed. CanvasContext has its own
package and hosting target; the Doppler/world sync does not copy artwork pages.
The unified page imports readable shader sources directly. Active historical
workloads belong to Fawn's `bench/browser/fixtures/fawn/`, outside hosting.

## Dream world sync

The `d4da.com/dream` surface is a static copy of Dream's browser runtime from
the sibling `../dream` repo.

- redirect wrapper owned here: `sites/d4da-com/dream/index.html`
- synced from `../dream` on every `npm run deploy:world`:
  - `app/` -> `sites/d4da-com/dream/app/`
  - `core/` -> `sites/d4da-com/dream/core/`
  - `adapters/` -> `sites/d4da-com/dream/adapters/`
  - `vendor/`, `protocol/`, `schemas/`, and `tools/index-builder/`
  - `assets/provider-config.v0.json` and provider configs under
    `assets/auth-providers/`
  - runtime asset subsets under `assets/`
  - selected Dream-native model artifacts under `assets/models/`

The sync script intentionally does not copy Dream's training corpus, benchmark
history, local worktrees, `node_modules`, or Doppler/HF embedding weights. The
embedding model remains download-on-demand through the HF artifact declared in
the Doppler catalog.

Plasma is vendored from the sibling `../plasma` repo under
`sites/d4da-com/dream/vendor/plasma/`, and the Dream browser import is rewritten
from `@deco/plasma` to `/dream/vendor/plasma/src/index.js`.
The hosted Dream copy also rewrites the embedding runtime URL to the HF
`Clocksmith/rdrr` artifact instead of `/doppler/models/local/`.

## Grid compatibility sync

The `d4da.com/grid` surface is a static compatibility copy of the Grid WebGPU
scene engine. The active D4DA systems route points users to
`https://simulatte.world` for the world-model product. The currently available
Grid browser artifact is owned by the sibling `../256one` repo at
`public/labs/grid/`.

- synced from `../256one/public/labs/grid/` on every `npm run deploy:world`
- vendored from `../plasma/` to `sites/d4da-com/grid/vendor/plasma/`
- `sites/d4da-com/grid/plasma/runtime.js` is rewritten so the browser Plasma
  module resolves under `/grid/vendor/plasma/`

Set `GRID_WORLD_SOURCE` or `GRID_PLASMA_SOURCE` to publish an alternate local
artifact without changing D4DA's route contract.

## Cerebras deck surface

The `d4da.com/c` surface is owned directly by this repo at
`sites/d4da-com/c/`. The HTML deck and companion diagram specs live there as
the canonical editable source.

## Canonical rule

- `d4da` repo is the only canonical owner of `d4da.com` and `data.d4da.com`.
- The legacy Simulatte redirect target is retained as historical config and is
  not part of the normal D4DA deploy path.
- The workspace root `deco/` must not contain a second Firebase Hosting config
  or duplicate world-site content for these surfaces.

### Publish a committed Doppler snapshot with another editor active

`DOPPLER_WORLD_SOURCE=/path/to/clean/doppler node scripts/sync-world-doppler.mjs --doppler-only`
accepts an explicit clean Git checkout. The same dirty-source and runtime-identity
checks apply; use the same variable for `scripts/check-world-doppler.mjs`. This
lets a publication use committed bytes while the ordinary sibling checkout has
unfinished edits. The Model Atlas is generated separately by Doppler's
`tools/build-model-atlas.js --output <atlas/index.html>`; its retained inspection
inputs are labeled and its `--check` rejects drift.

The app's `/bench` and `/bench/` both resolve to Phase 0 Exit Gates. This page
links to the public `/bench/` Explorer on d4da.com and loads no analytics.
The 2026-11-08 scoped hosting receipt records a single-file app publication that
retained all 130 other live files and the existing service rewrite. Normal app
builds retain this change from `apps/bench/index.html` and `firebase.json`.
