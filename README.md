# D4DA

**Bring your series. Forecast together. Reproduce every update.**

D4DA is building shared forecasting rooms: authorized time-series data, competing
forecasts, and a portable history of every input and update. Financial and macro
research is the first use case; the core is intended for other time series too.

A room has four actions: open a question, add streams, compare forecasts, and
share or fork the investigation. Local use should not require a wallet, cloud
inference account, or contribution obligation.

The app opens the cross-domain Data Explorer: captured historical comparisons,
calendar-aligned charts, source search and local import. Forecasting rooms remain
under `#rooms` (existing `#rooms/<id>` links are preserved). Examples are labeled
snapshots, not live source retrievals, and are never inserted into the archive
cache as if downloaded from their origin. Explorer CSV imports accept
`date,value` with ISO dates or timestamps and an optional `source_release`
column. Imported series stay on the device, with their filenames held in the
current browser session so the comparison can reopen there.

## Current state

Local rooms ingest CSV and seven starter sources, retain corrections and
input cutoffs, compare three baselines with a signed Chronos-Bolt Doppler Pack,
and export/import/fork complete investigations. Public rooms can share authorized
data and model bytes over WebRTC, issue complete forecasts to consenting peers,
and retain original signed results, comparisons and explicit outcome reviews.

The connected browser checks cover origin-disabled recovery, later source
updates, peer execution and rejection of corrupt contributions. They use browser
contexts on one Mac. Typed forecast streams, conditional scenarios and bounded
subscriptions now execute through the room controls. The application is deployed
at [data.d4da.com](https://data.d4da.com), with public signed signaling, bounded
source retrieval and the dedicated `turn.d4da.com` relay. Public UDP, TCP and TLS
episodes pass on the captured release, including Pack recovery, reconnect and
preserved updates. A separate controlled public relay outage recovers automatically.
These are two browser contexts on one Mac; physical phones and independently
operated networks remain unqualified.
Independent operators, forecast skill and improved decisions from history remain
unproved. [STATUS](docs/STATUS.md) retains passing checks, earlier
failures, cost comparisons and the exact limits of each result.

## Documentation

| Document | Job |
| --- | --- |
| [VISION](docs/VISION.md) | Product, customer, destination, and failure conditions |
| [SPEC](docs/SPEC.md) | Room, stream, custody, forecast, review, and acceptance contracts |
| [ARCHITECTURE](docs/ARCHITECTURE.md) | Current six-layer map and target ownership boundaries |
| [TODO](docs/TODO.md) | Six implementation gates and their proofs |
| [STATUS](docs/STATUS.md) | Implemented behavior, checks, failures, and unproved claims |
| [Research](docs/research/2026-09-05-forecast-rooms.md) | Primary forecasting, data-rights, and P2P references |
| [SECURITY](docs/SECURITY.md) | Threat model and security requirements |
| [Hosting surfaces](docs/hosting-surfaces.md) | Existing app/world routes and deployment procedures |
| [CATSCAN](CATSCAN.md) | Component intent and authority |
| [AGENTS](AGENTS.md) | Repository working instructions |

## Development

Use the Node/npm toolchain compatible with [package.json](package.json) and the
committed lockfile.

~~~sh
npm ci
npm run dev
~~~

`npm ci` prepares the retained Doppler model and DuckDB worker assets; it needs
Node/npm and `tar`. No model download account or signing key is required. Run
`npm run prepare:rooms` to verify/reconstruct those generated assets. The bundled
local qualification release expires on 2026-10-05 and requires a maintained
signed release update before further execution.

Existing validation commands:

~~~sh
npm test
npm run type-check
npm run build
npm run test:e2e
~~~

Use scoped tests while developing a boundary. Passing a mocked suite is not a
browser-network result. The build writes `dist/room-build.json`, binding its
source and output inventories; qualification reports retain that build identity.

For the complete UI journey, keep `npm run preview -- --port 5185` running after
a build, then run `npm run qualify:rooms:jobs:adverse`. This checks actual Doppler
execution, peer recovery, source updates, signed-result disagreement and missing
result cancellation. Reports and exports go under `artifacts/forecast-rooms/`.
`qualify:rooms:sources` checks all seven live source updates, unchanged releases,
retained forecasts and a separately labelled correction through automatic Doppler
execution. Set `D4DA_QUALIFICATION_ORIGIN` to the built preview or deployed app.
The smaller `qualify:rooms`, `qualify:rooms:collaboration` and `qualify:rooms:jobs`
commands isolate parts of that journey. `qualify:rooms:typed` exercises forecast
subscriptions/scenarios; `qualify:rooms:storage` checks the actual DuckDB worker
and persistent owner replacement; `qualify:rooms:history` runs the frozen
retrospective EIA selection experiment.

`npm run qualify:rooms:network` owns a local coturn process and HTTPS preview on
port 5192. It requires installed coturn, OpenSSL, Chrome and the built app.
`-- --tcp` selects TURN/TCP; `-- --webkit --no-recovery` checks desktop WebKit
with a mobile viewport after `npx playwright install webkit`. The default Chrome
episode reconstructs the real Pack through a forced relay, restarts that relay
and resumes a frozen page. Ephemeral test secrets and TLS keys are removed after
the episode. Physical phones and public networks require their own evidence.

Use `npm run qualify:rooms:network -- --origin=https://data.d4da.com` to exercise
the deployed room over public TURN/UDP. Add `--tcp` or `--tls` to require that
transport, or `--all-transports` to keep the issued server list unchanged.
`--interrupt-transfer` checks cancellation and persisted Pack resume.
The [hosting procedure](docs/hosting-surfaces.md#room-service-and-turn-deployment)
documents build pinning, real credential-expiry checks, and the explicit operator
option for a controlled public relay outage. Ordinary public checks do not restart
the relay. Every attempt retains its build identity and failures.

The custody fault harness imports source modules from a dev server on port 5184:
`npm run qualify:rooms:peers -- <complete-room-export.json>`. It retains corrupted
bytes and tests recovery after a serving peer disappears. These are local
qualification commands, not deployment or independent adoption evidence.

For the company/world site, run `npm run dev:world` and open
`http://127.0.0.1:8765/`. This dependency-free local server serves the same
shell for its SPA routes and disables asset caching during iteration.
`node tests/world-startup.smoke.mjs` checks fresh startup, required-asset
failure, first interaction, a shuffled pass, reload and mobile reduced motion.
The bootstrap loads configuration before the SPA and one private runtime owner;
legacy core/rendering script URLs delegate to that bootstrap.

The development script starts Vite. Existing application entry points are under
[apps](apps/); source is under [src](src/), with DuckDB isolated in workers.
Vite serves the room's signed signaling and fixed starter-source endpoints in
development and preview. `npm run source:start` runs that service independently
with Node 22. The existing `dev:p2p`, `signaling` and `test:swarm` interfaces remain
available for the legacy explorer's WebSocket/discovery protocol.

## Hosting

This repository owns two distinct surfaces:

- `data.d4da.com`: application, Firebase project `binesc`, hosting target
  `app`.
- `d4da.com`: world site, Firebase project `d4da-21169`, hosting target
  `world`.

Follow [hosting surfaces](docs/hosting-surfaces.md) for route and synchronization
ownership. Editing the specification does not deploy either surface.

## Participation and rights

Sharing is optional and requires authority for the selected data, model bytes,
derived outputs, and recipients. Digests identify content; signatures identify
statements by keys. Neither supplies missing rights or guarantees source truth.
Peer custody, complete-job capacity, and improved decisions from history each
require their own evidence.

Code licensing is documented in [LICENSE](LICENSE). Data and model licenses
remain separate.
