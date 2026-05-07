# Valera

Valera is the customer-facing product brand. `Columbo` remains the internal codename used in repo paths, file names, supported-path IDs, and technical contracts.

Valera is a local-first legal document operator. It uses compile, check, receipt, trace, and audit contracts. It is not a general-purpose legal chat surface.

## Canonical docs

Use these as the primary documentation set:

- [docs/supported-path.md](docs/supported-path.md) — current
  approved product path and fail-closed contract
- [columbo-design.md](docs/columbo-design.md) — product
  vision and design principles
- [docs/go-to-market.md](docs/go-to-market.md) —
  current wedge, buyer, and competitor framing
- [docs/README.md](docs/README.md) — canonical
  Valera doc map
- [docs/tasks/INDEX.md](docs/tasks/INDEX.md) — active task
  order and blockers

Treat this file as the overview, not the full operational source of truth.

## Market position

Valera is currently positioned as the first commercial wedge: a narrow
legal review workflow with bounded outputs and a strong trust story. The
product is not "private chat with documents." The product is a controlled legal
review operator that helps decide whether a packet is ready for external
sharing, with anchors, receipts, traces, and export evidence.

For the current GTM framing and source-backed market evidence, read:

- [docs/go-to-market.md](docs/go-to-market.md)

## What It Does

Valera handles one bounded workflow well:

1. ingest a sensitive legal packet for external sharing
2. parse and normalize locally
3. run local retrieval plus extraction for redaction-review findings
4. review anchors, diffs, policy blocks, and operator decisions
5. export a controlled redaction packet plus receipt

The core promise is speed with proof. Every export-grade action must be anchored, checked, and receipted.

The first supported product truth is not generic legal AI. It is one legal
redaction-review workflow on an approved local path.

## Product Shape

Valera should feel like a disciplined review instrument:

- matter queue instead of prompt-first entry
- document viewer with exact span grounding
- findings queue with exception-first triage
- summary and redaction review in the same workspace
- receipt drawer for policy, provenance, and export evidence
- protected-session state always visible

The operator should never guess what the machine did, why it did it, or whether the app left the boundary.

## Stack

- `Doppler`: local model loading and inference
- optional `Doe.js`: local compute helpers where structured GPU work is useful
- `Preact` plus plain `HTML`, `CSS`, and `JavaScript`

The active product surface is Preact-only. Legacy custom-element primitives have
been retired.

## Desktop Installability

Valera should ship first as an installable desktop PWA before it needs a native
wrapper. The minimum shape is simple:

```html
<link rel="manifest" href="/manifest.json">
<meta name="theme-color" content="#1a1a1a">
```

The real work lives in the manifest: `name`, `short_name`, `start_url`,
`display`, icons, screenshots, shortcuts, and desktop-only fields such as
`display_override`, `file_handlers`, `protocol_handlers`, and `launch_handler`.

Important details for desktop:

- `display_override: ["window-controls-overlay", "standalone"]` gives the most
  native-feeling installed window on supporting Chromium browsers
- screenshot entries with `form_factor: "wide"` improve the desktop install
  metadata on stores and install surfaces that choose to show them
- `shortcuts` can populate launcher, taskbar, or dock context menus where
  supported
- `file_handlers`, `protocol_handlers`, and `launch_handler` are useful, but
  still limited / experimental and should be treated as capability probes
  rather than baseline product assumptions
- Chromium install promotion depends on HTTPS, installability metadata, and
  browser heuristics; Safari on macOS supports a separate `Add to Dock` web app
  flow rather than the same install-prompt contract

Current repo status: this checkout now wires a linked web app manifest, install
icons, screenshots, and a lightweight service worker for desktop PWA packaging.
Desktop manifest file associations and launch behavior are now wired for the
supported Valera file types. `protocol_handlers` are still future work. The
design target is documented in
[docs/columbo-design.md](docs/columbo-design.md).

Source references:

- [web.dev: What does it take to be installable?](https://web.dev/articles/install-criteria)
- [MDN: `display_override`](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest/Reference/display_override)
- [MDN: `screenshots`](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest/Reference/screenshots)
- [MDN: `file_handlers`](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest/Reference/file_handlers)
- [MDN: `protocol_handlers`](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest/Reference/protocol_handlers)
- [MDN: `launch_handler`](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest/Reference/launch_handler)
- [web.dev: Window Controls Overlay](https://web.dev/articles/window-controls-overlay)
- [Apple Support: Turn a website into an app in Safari on Mac](https://support.apple.com/guide/safari/add-to-dock-ibrw9e991864/mac)

## Architecture

Source code lives under `src/`. Browser roots `src/app/main.tsx` +
`src/app/bootstrap.tsx`, plus `src/workers/inference-worker.js`, own
adapter wiring and stitch the layers together.

```
                    ┌──────────────────────────────────┐
                    │  Root                            │
                    │  src/app/main.tsx                │
                    │  src/app/bootstrap.tsx           │
                    │  src/workers/inference-worker.js │
                    └──────────────┬───────────────────┘
                                   │
              ┌────────────────────┴───────────────┐
              │                                    │
              ▼                                    ▼
 ┌──────────────────────────┐       ┌───────────────────────────────┐
 │  Presentation            │       │  Application                  │
 │  src/presentation/*      │       │  src/app/*                    │
 └────────────┬─────────────┘       └──────────────┬────────────────┘
              │                                    │
              │                                    ▼
              │                     ┌───────────────────────────────┐
              │                     │  Domain                       │
              │                     │  src/domain/*                 │
              │                     └──────────────┬────────────────┘
              │                                    │
              └────────────────────┬───────────────┘
                                   ▼
                    ┌──────────────────────────────┐
                    │  Primitives                  │
                    │  src/primitives/*            │
                    └──────────────────────────────┘
```

| Layer        | Directory                                    | Role                                   |
| ------------ | -------------------------------------------- | -------------------------------------- |
| Root         | `src/app/main.tsx` · `src/app/bootstrap.tsx` · `src/workers/inference-worker.js` | owns `src/adapters/*`, wires everything |
| Presentation | `src/presentation/*`                         | Preact shells/panels and view dispatch |
| Application  | `src/app/*`                                  | orchestrates state and use cases       |
| Domain       | `src/domain/*`                               | business logic, contracts, ports       |
| Primitives   | `src/primitives/*`                           | stateless utilities, no domain imports |

Layer boundaries are enforced by `tests/contracts/layer-boundaries.test.js`. Presentation and
Application are peers — both reach Primitives directly. Application also uses Domain.
Neither imports from `src/adapters/*` directly. Per-folder `src/<folder>/README.md` files
document ownership, boundaries, and entry points; `docs/reorg-map.md` is the
migration record for the source-tree relocation.

## Interaction Model

The app is designed around control and review for 2027 and beyond, using hardware people already have:

- keyboard-first navigation for high-throughput review
- touchpad-friendly lateral movement across panes, diffs, and pages
- minimal mode switching
- explicit stage state instead of hidden agent state
- batch actions for repetitive review without hiding decisions

Suggested shortcuts:

- `J` / `K`: next and previous finding
- `[` / `]`: previous and next page
- `Y`: accept finding
- `N`: reject finding
- `F`: focus the selected finding row
- `E`: stage export
- `?`: keyboard map

## Visual Direction

The visual system should be black and white first, with red and blue as sparse secondary accents. It should feel sharp, editorial, and high-trust. Avoid cloud-dashboard softness, AI ornament, and decorative motion. Use opacity lightly for hover, disabled state, and layered focus only.

## Prototype

The key entry points are:

- [index.html](index.html) — HTML shell
- [src/app/main.tsx](src/app/main.tsx) — browser entrypoint
- [src/app/bootstrap.tsx](src/app/bootstrap.tsx) — composition root
- [src/workers/inference-worker.js](src/workers/inference-worker.js) — worker composition root
- [src/presentation/ui.tsx](src/presentation/ui.tsx) — shared Preact UI layer
- [src/domain/ports.js](src/domain/ports.js) — capability shape contracts
- [src/domain/contracts.js](src/domain/contracts.js) — export package and training bundle contracts

For the complete file-to-role map, see [docs/folder-map.md](docs/folder-map.md).

It demonstrates the integrated system shape:

- matter queue
- source review
- findings triage
- redaction and summary review
- receipt timeline
- protected-mode control
- keyboard-first review loop

The current implementation uses the real `runIntent` + `AuditLog` path to produce receipts, traces, and timeline entries from actual compile/check/dispatch behavior.

What is already live in this slice:

- real accept and reject matters through legal manifests
- IndexedDB-backed local matter persistence with receipt storage
- protected-session API blocking inside the app shell (`fetch`,
  `XMLHttpRequest`, `WebSocket`, `EventSource`, `WebTransport`,
  `RTCPeerConnection`, and `sendBeacon`)
- deterministic text and heuristic PDF parsing
- browser PDF geometry extraction, coordinate-based review overlays, and
  flattened PDF export with no recoverable text layer
- exact span grounding for imported findings
- grounded summary-review items carried from extraction into the review UI and
  export bundle
- image OCR preprocessing for scanned pages plus an OCR / document-vision seam
  currently pinned to `qwen-3-5-2b-q4k-ehaf16`
- mandatory Doppler-backed extraction on the approved path; retrieval remains prototype-only
- approved Doppler models are imported into browser OPFS from the served RDRR
  source before load, so repeat sessions use the local cache path

Supported-path contract:

- Pure constants and validation: [src/domain/supported-path-spec.js](src/domain/supported-path-spec.js)
- Runtime config layer: [src/app/supported-path.js](src/app/supported-path.js)
- Human-readable contract: [docs/supported-path.md](docs/supported-path.md)
- Workflow-step ML method map: [docs/ml-method-map.md](docs/ml-method-map.md)
- Supported product truth is one approved legal-review path with pinned local inference, explicit allowed inputs, and fail-closed behavior
- Newcomer handoff docs: [docs/README.md](docs/README.md)

Local browser bring-up:

- run `npm run serve:local`
- this serves both the Valera app and `/doppler/models/...` from one origin so
  private mode can see the pinned local model manifests

What is still partial:

- PDF parsing is heuristic rather than a full layout parser
- browser-analyzed PDFs can now export through a flattened local redaction
  path, including OCR-derived pages when Valera can synthesize page geometry
  and record OCR provenance; OCR-backed PDF pages still fail closed when either
  of those is missing
- OCR preprocessing (grayscale, threshold, ink projection, line segmentation) is
  real. The current implementation seam still fails closed until Doppler exposes
  a real local OCR / document-vision text-recovery surface for the pinned
  `qwen-3-5-2b-q4k-ehaf16` model. See `columbo/docs/ocr-model-evaluation.md`
- the approved path requires a pinned Qwen 3.5 0.8B extraction stage. Retrieval
  is off on the approved profile and remains available only in prototype
  profiles. If the approved extraction model path is unavailable, Valera must
  fail closed and must not export as a supported product result.
- protected mode now blocks worker-side remote/Hugging Face fallback loads and
  OS-level hardening still needs a native wrapper or managed environment
