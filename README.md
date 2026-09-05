# D4DA

**Bring your series. Forecast together. Reproduce every update.**

D4DA is building shared forecasting rooms: authorized time-series data, competing
forecasts, and a portable history of every input and update. Financial and macro
research is the first use case; the core is intended for other time series too.

A room has four actions: open a question, add streams, compare forecasts, and
share or fork the investigation. Local use should not require a wallet, cloud
inference account, or contribution obligation.

## Current state

The repository contains WebRTC/discovery, catalog, content-addressed storage,
DuckDB query paths, Arrow transport, charts, plugin subscriptions, and optional
Base settlement code. The forecasting-room contracts are implementation targets.

At the 2026-09-05 audited baseline, four selected suites passed 155 tests, while
type checking failed at an Arrow string-column boundary. The audit also found
application acceptance and historical-cutoff gaps. It did not establish an
independently operated network, a qualified forecasting model integration, or
external room adoption. See [STATUS](docs/STATUS.md) for the retained evidence.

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

Existing validation commands:

~~~sh
npm test
npm run type-check
npm run build
npm run test:e2e
~~~

Use scoped tests while developing a boundary. Passing a mocked suite is not a
browser-network result. The current baseline failures are recorded rather than
hidden by these instructions.

The development script starts Vite. Existing application entry points are under
[apps](apps/); source is under [src](src/), with DuckDB isolated in workers.
For local signaling and mesh development, the repository also provides
`npm run dev:p2p` and scoped `test:swarm` scripts. Check their actual output
and environment before claiming live connectivity.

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
