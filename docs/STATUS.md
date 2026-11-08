# D4DA evidence status

Updated 2026-09-06 UTC. The original inspected baseline was
`13697f72f14c7e9bf9eb9ac1ab1e4f67bde29613`; the records below identify each later
source/package/build separately. The app, room service and dedicated relay are
deployed; the public checks below do not establish a fully qualified release for
independent networks or physical phones.

The approved direction is shared forecasting rooms, financial research first,
with a general time-series core. [SPEC](SPEC.md) owns the contracts. Current
implementation evidence follows; the original audit remains below as historical
adverse evidence.

## Explorer restoration: 2026-11-07

The owner requested restoring the cross-domain chart experience at the front door.
`/` now opens the explorer; `#rooms` and `#rooms/<id>` retain forecasting rooms.
This is a presentation change, not new qualification of forecasting or peer sharing.

The chart uses a shared timestamp domain instead of stretching each series by row
index. Captures load independently of DuckDB, retain their dates and source identity,
and never enter the origin cache. Failed and superseded comparisons preserve the
accepted chart. Cache/peer early returns now release loading state. Query-string
reloads preserve the selected comparison and view.

Four retained 2025 captures add daily maximum GFZ Kp, global USGS magnitude-4.5+
earthquake counts, and English Wikipedia Aurora/Earthquake user pageviews. Source
responses, compressed/raw hashes, acquisition times and reductions are retained in
`src/data/explorer-captures.json` and `public/explorer-data/`. These are historical
snapshots, not live measurements or causal evidence. Missing source days fail the
capture build; the incomplete transit-source candidate was not included.

Verification: TypeScript passed; 95 focused unit checks and five design checks
passed. The production preview passed 20 Chrome browser checks, including blocked
DuckDB, real canvas pixels, snapshots without origin keys, reload, table/receipt,
failed and superseded fetches, cache reuse, search, room navigation and 390px layout.
The same 20 checks passed on https://data.d4da.com/ after app-only deployment.
Hosted source/output/seed hashes matched the checked artifact from `d81b6b5`.
See [retained evidence](../artifacts/explorer/20261107-repair/README.md).
Controlled FRED replies are explicitly test fixtures, not live-source evidence.

The existing Reploid forecasting package and signed room WebRTC transport remain.
Reploid's general swarm interface is not a verified drop-in replacement for the
room lease, identity and permission contracts; this release makes no new claim of
Reploid transport integration or multi-device qualification.

## Live starter-source updates: 2026-09-06

All seven starter rooms now connect their captured histories to current source
retrieval: EIA storage, FRED federal funds/WTI, ECB EUR/USD, Open-Meteo reanalysis,
and Wikimedia AI/Bitcoin pageviews. Each offers **Check source update** and
optional five-minute polling while the room is open. The existing automatic
forecast subscription reacts to accepted changes. These are public-source
release checks, not real-time market quotes or background-service guarantees.

`source-requests.ts` owns the fixed request identities, `source-data.ts` shares
parsing with offline capture preparation, and `source-updates.ts` verifies
retrieval receipts before `RoomService.publish`. Original source bytes and
unknown release instants remain explicit. Corrections create new versions;
unchanged rows add acquisition evidence without duplicate versions. Invalid
sources, hashes, schemas, calendars and oversized responses are rejected;
failures use the existing room records. The extracted CSV field parser preserves
quoted ECB fields without changing the captured assets.

Evidence:

- [Public browser episode](status/2026-09-06-source-updates/public-browser.json):
  all seven live publisher requests, exact accepted source hashes, manual and
  polling refresh, idempotent repeats, and four actual baseline/Doppler forecasts
  before and after retrieval. A separately labelled injected pageview correction
  changes the first input by exactly 17, produces automatic forecasts and keeps
  earlier runs/results intact. A wrong digest is rejected and recorded; reload
  preserves the accepted history. This is one Mac/Chrome, not an independent user.
- [Public service checks](status/2026-09-06-source-updates/service-public.json)
  retain signed credential issuance, replay/expiry/tampering rejection and EIA
  acquisition. The browser episode covers the six additional public routes.
  [Packaged-service checks](status/2026-09-06-source-updates/packaged-service.json)
  exercise all seven routes from the dependency-free distributable service.
- [Public TLS episode](status/2026-09-06-source-updates/public-tls.json): all
  124 public outputs match the build, the exact Pack and forecast artifacts
  transfer with origins blocked, interrupted transfer resumes, simultaneous
  reconnect settles, and page freeze/resume accepts a later version without
  rewriting old forecasts. The shared relay was not restarted.
- [Unit suite](status/2026-09-06-source-updates/unit-tests.txt): 2,864 pass,
  seven skip. [Final source tests](status/2026-09-06-source-updates/source-tests-final.txt)
  pass 13 cases. [Type checking](status/2026-09-06-source-updates/types.txt)
  passes; lint has zero errors and the same 512 existing warnings.
- [Clean installation](status/2026-09-06-source-updates/clean-build.json)
  reproduces all 124 outputs and the source inventory exactly from the
  [captured source/distribution](status/2026-09-06-source-updates/capture.json).

Adverse evidence remains. The first [source test attempt](status/2026-09-06-source-updates/source-tests-initial-failure.txt)
used the wrong fixture-relative path; the initial type check rejected a test
response backed by `ArrayBufferLike`. Both test-boundary errors were repaired.
The first [browser attempt](status/2026-09-06-source-updates/local-browser-failure.json)
failed because CDP's text response body omitted EIA's three-byte UTF-8 BOM.
The replacement check reads the actual accepted artifact from IndexedDB and
compares it with the response digest; it does not relax byte equality.
The successful public run experienced a [teardown/reporting delay](status/2026-09-06-source-updates/teardown-diagnostic.json)
after application checks completed. Read-only Node inspection preceded eventual
successful completion; its cause remains unresolved.

[Published release](status/2026-09-06-source-updates/release.json):
`data.d4da.com`, Hosting `f6c631561f0b1794`, 2026-09-06 19:28:30 UTC;
Cloud Run `d4da-room-source-00005-znq`, pinned by `fh-f6c631561f0b1794`.
Source: `sha256:77ce224d51296a74f6c6def28dc598121fd390cea66d45d07284dac4140a538e`.
Outputs: `sha256:8c59cfffd4eae9047cc61ddf1f3e113183ff6ef6d5db9cef5040bf2b0891ce6f`.
The prior Hosting/service pin remains a rollback target. The world site and
TURN installation are unchanged. [Evidence copies](status/2026-09-06-source-updates/manifest.json)
identify original hashes and private-path normalization. Existing independent
network/phone, adoption, forecast-skill and performance limits remain unchanged.

## Rooms UI restoration: 2026-09-06

The new room experience restores the rotating 4, an interactive WebGPU graph,
and seven captured starters. The compact default controls retain model options,
provenance, outcome review, automation and manual connections behind disclosures.
Joining remains possible before creating a room. The independent explorer now
loads four two-series examples from the same captured source bytes.

| Starter | Observations | Cadence and last captured period |
| --- | ---: | --- |
| Natural gas storage | 585 | Weekly, 2026-08-28 |
| Effective federal funds rate | 1,099 | Daily, 2026-09-03 |
| WTI spot price | 157 | Weekly closing observation, 2026-08-28 |
| EUR/USD reference rate | 158 | Weekly closing observation, 2026-09-04 |
| New York temperature reanalysis | 730 | Daily, 2026-08-31 |
| AI Wikipedia attention | 734 | Daily, 2026-09-04 |
| Bitcoin Wikipedia attention | 734 | Daily, 2026-09-04 |

These are captured histories, not live quotes. Week labels do not establish
release instants. Weather values are estimates; Bitcoin attention is not its
price. Original source bytes, transformation rules, digests, attribution and
permission URLs are retained in the [catalog](../src/rooms/starter-catalog.json)
and existing EIA fixture. [Permission capture receipts](status/2026-09-06-room-ui/permission-receipts.json)
identify the consulted primary sources. Missing calendar periods fail validation.

The [actual built-UI episode](status/2026-09-06-room-ui/ui-final.json) executes
all seven starters through three baselines and the signed Doppler Chronos Pack;
reload, re-execution and complete export succeed with data/model origins blocked.
It also checks date/value inspection, keyboard controls, viewport culling,
390px layout, reduced motion, Canvas fallback and all four explorer examples.
Chrome reports Apple/Metal. The measured CPU chart-frame work remains below
16 ms in that workload; this is not a GPU elapsed-time or broad-device claim.
[Pixel checks](status/2026-09-06-room-ui/renderer-final.json) verify one-second
epoch spacing, trillion-scale values and vertical offset against expected
positions in both WebGPU and Canvas. The old uniform-buffer overflow and
absolute Float32 precision loss are repaired. Line width now uses instanced
segments. The 100,000-point comparison records CPU submission time separately.

[Unit tests](status/2026-09-06-room-ui/unit-tests.txt): 2,851 pass, seven skip.
[Type checking and lint](status/2026-09-06-room-ui/checks.txt): no errors,
512 existing warnings. [Peer/typed-stream composition](status/2026-09-06-room-ui/peer-controls-final.json)
preserves multi-peer Pack recovery, immutable updates, admitted review,
conditional subscriptions and transaction-abort recovery through the disclosed
controls. That episode uses the final application build. Neither check establishes
independent participation.

Adverse records remain: the first [UI episode](status/2026-09-06-room-ui/ui-reload-failure.json)
rejected an incidental origin request during local-room loading; the application
now waits for its local room snapshot before mounting a starter preview. An
[interrupted diagnostic](status/2026-09-06-room-ui/ui-interrupted.json) had an
unbounded explorer wait. The [peer-control attempt](status/2026-09-06-room-ui/peer-controls-failure.json)
failed on an obsolete checkbox label after earlier transfer steps passed.
The updated harnesses retain their acceptance oracles and bounded waits.
The earlier join/render benchmark failures and independent-network/phone gaps
below remain unresolved by this UI work.

The [build receipt](status/2026-09-06-room-ui/build.json),
[captured source/distribution archives](status/2026-09-06-room-ui/capture.json)
and [evidence manifest](status/2026-09-06-room-ui/manifest.json) identify the
reviewed release. A [fresh installation](status/2026-09-06-room-ui/clean-build.json)
reproduces all 124 distribution outputs and the source inventory exactly on the
same Mac/Node toolchain.

[Published](status/2026-09-06-room-ui/live-release.json) at **data.d4da.com**,
Hosting version `ec6d7715a5fb393c`, 2026-09-06 18:44:44 UTC. Output identity:
`sha256:f0728257946683a29d741f433ac6198dfed66106355b70064dd42073a606f416`.
The existing `fh-08b845d04d0bc91f` tag still pins service revision
`d4da-room-source-00004-fmt`; this UI publication reuses that service.
The [public UI episode](status/2026-09-06-room-ui/ui-public.json) passes all
seven starters, local Doppler execution, reload/export, fallback, mobile layout
and four explorer comparisons. The [public TLS episode](status/2026-09-06-room-ui/tls-public.json)
verifies all deployed distribution files and API routes, then transfers
37,061,684 accepted artifact bytes with origins blocked. Cancellation/resume,
simultaneous reconnect and Chrome freeze/resume pass while earlier forecasts
remain exact. The shared relay was not restarted. This is still one Mac/operator;
physical phones and independently operated networks remain separate proof.

## Earlier public deployment evidence: 2026-09-06

The deployed application is [data.d4da.com](https://data.d4da.com). Hosting version
`08b845d04d0bc91f` pins Cloud Run revision `d4da-room-source-00004-fmt` through
`fh-08b845d04d0bc91f`. Its browser output identity is
`sha256:b248617ba6d8f06b0d0a30f78ba39688b3a826f9cae2865c7c224543e9121fc0`;
the [captured build](status/2026-09-06-public-release/2026-09-06T14-39-07.300Z-8c792ced-build.json)
records source `sha256:c8c978d453b8a29a8c392339cf44b3bb9dfb720aa12fe323dafea92bb229e959`.
Later relay and qualification-script changes have their own receipts; they are
not retroactively included in this browser source capture. The separate world
site was not part of this deployment.

| Class | Evidence | Result and limit |
| --- | --- | --- |
| Deployed source and routes | [Hosting](status/2026-09-06-public-release/2026-09-06T14-42-30.621Z-f5fdc202-hosting-live.json), [Cloud Run](status/2026-09-06-public-release/2026-09-06T14-42-30.621Z-f5fdc202-service-live.json), [source comparison](status/2026-09-06-public-release/2026-09-06T14-42-30.621Z-f5fdc202-service-source-comparison.json), [public API](status/2026-09-06-public-release/2026-09-06T14-43-14.027Z-b9276419.json) | Eleven allowlisted service files and the exact package receipt match the captured deployed source. Public EIA retrieval and valid signed requests work; unsigned, expired, replayed and tampered requests are rejected. Single-instance in-memory signaling remains an operating limit. |
| Passing application checks | [Tests](status/2026-09-06-public-release/2026-09-06T14-37-51.108Z-0a56fcc2-tests.txt), [check](status/2026-09-06-public-release/2026-09-06T14-37-51.108Z-0a56fcc2-check.txt) | 86 files; 2,843 passed, seven skipped. Type checking passed; zero lint errors, 512 warnings. Includes the ICE candidate-generation regressions. Later relay/harness changes have actual operating checks, not a claim that this suite tested the VM. |
| Reproducible distribution | [Clean build comparison](status/2026-09-06-public-release/release-2026-09-06T14-46-01.678Z-384f3df0.json) | Fresh installation from the captured source and retained packages reproduces the same source inventory and all 110 distribution outputs. Same Mac/Node toolchain. Source/distribution archives and rollback identities are indexed in the manifest. |
| Operating relay | [Upgrade](status/2026-09-06-public-release/2026-09-06T14-37-51.264Z-3543d9d0-upgrade.log), [running process](status/2026-09-06-public-release/2026-09-06T14-54-01.978Z-06e15995-relay-live.json), [packet restrictions](status/2026-09-06-public-release/2026-09-06T14-54-01.978Z-06e15995-firewall-packets.json) | Dedicated `turn.d4da.com`, reserved `34.134.127.183`, coturn 4.17.2 from the pinned archive. `make check` and 15 upstream unit-test targets pass. The actual executable hash matches its build receipt. The certificate is publicly trusted; the exact self-IP exception remains limited to UDP allocation ports by a required firewall service. |
| Public Chrome transports | [Serial matrix](status/2026-09-06-public-release/release-2026-09-06T14-58-21.202Z-e489f719.json), [UDP](status/2026-09-06-public-release/2026-09-06T14-58-21.449Z-50bf1cab.json), [TCP](status/2026-09-06-public-release/2026-09-06T14-59-41.546Z-86bff0d3.json), [TLS](status/2026-09-06-public-release/2026-09-06T15-01-15.762Z-94c4d7d3.json) | All three pass consecutively without relay resets between cases. Each accepts 37,061,684 artifact bytes and 65 transfers, including the exact signed Pack and four forecast results with origin retrieval blocked. Reconnect and source updates preserve prior runs; TLS also cancels and resumes an incomplete transfer. Two contexts on one Mac/operator, not independent clients. |
| Actual public relay outage | [Unfiltered configuration and outage](status/2026-09-06-public-release/2026-09-06T14-55-15.575Z-6fecca03.json) | All issued transports remain available; the selected path is UDP. The real systemd relay stops, native ICE reports failure, and signed renegotiation restores room operation after restart. A later source version is accepted without changing earlier forecasts. Stop/start commands and their exit statuses are retained. |
| Credential lifetime | [Final-quota ten-minute expiry](status/2026-09-06-public-release/2026-09-06T14-58-22.559Z-68f5d6b8.json) | coturn 4.17.2 rejects the expired credentials with zero candidates and two 401 errors. Refreshed credentials produce two TLS relay candidates with no errors. This final-quota run spans no relay restart; the earlier expiry run with a quota error on refresh remains retained separately. |
| Infrastructure usage | [Observed VM counters](status/2026-09-06-public-release/release-2026-09-06T14-59-48.528Z-3f1cc661.json) | Monitoring returns 382,176,837 received bytes and 228,696,389 sent bytes through its latest 14:57 sample. These totals include provisioning/downloads and test traffic. Billed cost is unknown; traffic and configured limits are not an invoice or a per-job cost. |
| External adoption | No new admitted evidence | No independently operated browser/phone episode, returning researcher, paid use or recurring revenue is established. Free voluntary retention still counts. |

The original relay ran vulnerable coturn 4.6.1. The pinned upstream installation
addresses [CVE-2026-73215](https://security-tracker.debian.org/tracker/CVE-2026-73215).
Its first build failed on a missing unit-test dependency; the metadata runner
nevertheless returned zero. The original report is preserved with a separate
[failed-outcome correction](status/2026-09-06-public-release/release-2026-09-06T14-37-51.113Z-1b543af2.json).
Direct startup execution now propagates failures, and a live process check is
required. A later probe initially missed systemd's private `/tmp` namespace;
reading through the process mount namespace established the actual configuration.

The [earlier TLS statistics failure](status/2026-09-06-public-release/2026-09-06T14-08-06.635Z-729ea1d3.json)
remains failed. Selected pairs can change before their counters settle. The
qualification now retains bounded successive samples under the same endpoint,
protocol and counter checks; missing fields and zero counters remain visible.
A separate application bug published an empty new SDP while ICE still reported
the previous generation complete. The mesh now waits for actual candidates and
releases failed attempts so a fresh connection can recover.

The [post-upgrade TCP failure](status/2026-09-06-public-release/2026-09-06T14-48-54.292Z-2c05bd4e.json)
exhausted its attempts with allocation error 486. The previous 10 MB/s per-session
reservation consumed the 50 MB/s aggregate allowance in five allocations.
The relay now caps each session at 1 MB/s, permitting 50 full-bandwidth
reservations under the same aggregate ceiling; allocation-count limits remain
eight per username and 128 total. Peak per-session speed is lower. Multiple
interfaces, transports and overlapping generations still consume allocations,
and candidate errors remain visible in passing episodes. This is a bounded
two-client proof, not a 50-client capacity result.

The [public evidence manifest](status/2026-09-06-public-release/manifest.json)
indexes original and retained hashes, including rejected comparisons, allocation
failures, source/build mismatches and rollback records. Machine-local home paths
are removed only in the documentation copies; original artifacts are unchanged.
Public operation does not reverse the history-selection null result, local
execution's latency victory, or the performance failures recorded below.

Fresh benchmarks against this exact public build still fail: Chrome's join is
**53.5 ms**, and pinned Chromium's join is **53.3 ms**, against the unchanged
**50 ms** limit. Both return all 100,000 expected rows with zero mismatches.
Chrome meets the canvas target; pinned Chromium records **32.7 fps** and
**50.7 ms** P99, missing the unchanged **60 fps / 32 ms** benchmark thresholds.
The [Chrome](status/2026-09-06-public-release/benchmark-2026-09-06T15-04-40.488Z-9c307855.json)
and [Chromium](status/2026-09-06-public-release/benchmark-2026-09-06T15-07-12.037Z-61698090.json)
reports retain those failures; deployment did not repair them.

Subsequent isolated query candidates also missed the 50 ms target: overlapping
the two input reads took **53.7 ms**, always folding revisions without the
preliminary scan took **75.4 ms**, and a combined ordered scan took **62.7 ms**.
All retained exact row agreement. The candidates were rejected; the original
query source remains unchanged and the local distribution was restored to the
captured public build. The phase diagnostic measured about 11 ms for revision
classification and 25 ms for the two input reads. Its browser capability capture
reports Metal in Chrome and software rendering in pinned Chromium; this is
diagnostic context, not a repair or permission to relax the canvas target.
The [attempt records](status/2026-09-06-public-release/manifest.json) retain these
losses alongside the public network passes.

The [final live check](status/2026-09-06-public-release/release-2026-09-06T15-28-55.342Z-ef85cc45.json)
rechecks the published build receipt, Hosting version/tag, Cloud Run revision,
and actual coturn executable after all public transport and expiry episodes.

Remaining release acceptance includes physical phones, independent networks and
operators, broader browser disposal/eviction, and observed returning use. Private
sharing remains disabled. The model qualification expires on **2026-10-05**;
the next maintained signed release remains outstanding. The six implementation
gates are unchanged.

## Historical local repair evidence: 2026-09-06, before deployment

| Class | Evidence | Result and limit |
| --- | --- | --- |
| Implemented behavior | [Architecture](ARCHITECTURE.md), [room network client](../src/network/room-network-client.ts), [mesh owner](../src/rooms/mesh-transport.ts), [service](../server/room-network.mjs) | Signed automatic invitations, expiring TURN configuration, relay-only selection, bounded mailbox/retry handling, ICE recovery and pending-handshake cleanup. These source mechanisms do not establish every network topology. |
| Passing tests | [Full suite](status/2026-09-05-forecast-rooms/repair-full-tests.txt), [type check](status/2026-09-05-forecast-rooms/repair-type-check.txt), [lint](status/2026-09-05-forecast-rooms/repair-lint.txt) | 85 files; 2,834 passed, seven skipped. Type checking passed. Lint: zero errors, 512 warnings. Actual signed HTTP tests are distinct from mocked RTC lifecycle regressions. |
| Legacy browser composition | [E2E report](status/2026-09-05-forecast-rooms/repair-e2e.json) | Three Chromium tests passed through actual WebRTC and DuckDB queries in the retained explorer fixture. They do not qualify room rights or production NAT. |
| Physical TURN/UDP | [Final relay episode](status/2026-09-05-forecast-rooms/repair-turn-udp.json) | Actual Chrome 152, coturn 4.17.2 and two isolated contexts on one Apple M3. Both selected relay candidates; 37,061,684 artifact bytes and 65 accepted transfers include the signed Doppler Pack and four forecast results with origin requests blocked. Simultaneous ICE restart, actual relay process loss/restart and frozen-page resume passed. |
| Physical TURN/TCP | [TCP episode](status/2026-09-05-forecast-rooms/repair-turn-tcp.json) | Same full custody/recovery/freeze episode over browser-reported TCP relay connections. This predates the final mailbox and handshake cleanup; its exact earlier build is retained. |
| WebKit relay transfer | [WebKit episode](status/2026-09-05-forecast-rooms/repair-turn-webkit.json) | Desktop WebKit 26.0, mobile viewport, HTTPS and production CSP; 3,315 room-artifact bytes in three transfers, no model execution or recovery assertion. Browser relayProtocol was missing. Selected relay candidates plus the sole operating UDP listener establish the tested transport; the missing field stays null. This is not a physical iPhone. |
| Service/relay packaging | [Standalone check](status/2026-09-05-forecast-rooms/repair-service-packaging.txt), [package receipt](status/2026-09-05-forecast-rooms/repair-service-package.json) | Repeated 11-file service packages are identical and run without node_modules. Real canonical signed requests receive valid expiring credentials. Actual coturn started with the production launcher and completed a hostname-verified TLS 1.3 handshake using a locally trusted test certificate. Public trust and browser TURN/TLS allocation remain unqualified. |
| Typed room composition | [Built UI episode](status/2026-09-05-forecast-rooms/repair-typed-streams.json) | Forecast stream, declared scenario, numerically different conditional subscription, correction-triggered immutable result, real peer synchronization, persisted attempt budget and explicit restart after reload. An injected actual IndexedDB transaction abort leaves no partial version. Chronos remains univariate; conditional covariates use seasonal regression. |
| Complete jobs and adverse behavior | [Built UI jobs](status/2026-09-05-forecast-rooms/repair-complete-jobs.json) | Two complete Doppler providers; all quantiles agree; original Poolday records survive export/sync. Tampered receipt, fully signed disagreement and missing result are rejected. Actual provider channel loss after worker submission fails in 8,410.95 ms without adding accepted peer results. This is one operator, not independent capacity. |
| Physical storage | [Worker episode](status/2026-09-05-forecast-rooms/repair-storage.json) | Independent DuckDB workers serialize ownership, preserve both writes and producer statistics, recover after last-client close and abrupt owner termination following an acknowledged write, and retain exact temporal/null behavior. Browser eviction and power-loss durability remain unqualified. |
| Distribution | [Clean comparison](status/2026-09-05-forecast-rooms/repair-clean-comparison.json), [install](status/2026-09-05-forecast-rooms/repair-clean-install.txt), [build](status/2026-09-05-forecast-rooms/repair-clean-build.txt), [receipt](status/2026-09-05-forecast-rooms/repair-clean-build-receipt.json) | Fresh installation without dependencies, generated assets or private keys restores the pinned packages. Source inventories and 110 distribution outputs match the root build exactly. Same Mac/Node 22/npm; no cloud image or deployment claim. |
| Dependency checks | [Before](status/2026-09-05-forecast-rooms/repair-dependency-audit-before.json), [after clean install](status/2026-09-05-forecast-rooms/repair-dependency-audit-after.json) | npm audit went from 20 affected package entries (two critical, 13 high, four moderate, one low) to zero reported advisories. Patched compatible dependencies and removed unused ts-proto. This is an advisory check, not a complete security audit. Portable failure records now reject executable object-shaped UI fields. |
| External adoption / paid use | No new admitted external evidence | Implementer-operated contexts, rehearsed reviews and package checks are not independent retained use. Free voluntary adoption remains a valid external test. |

The final browser distribution is
`sha256:38ff30c3c107744fe51c2829e46e2a4f894e0717508636a92cfa03b86d89a0ee`.
The [final receipt](status/2026-09-05-forecast-rooms/repair-build-receipt.json)
records its source inventory. Final UDP evidence executes those identical output
bytes; subsequent server documentation and CLI-summary edits changed the recorded
source inventory without changing the output. The typed/jobs/storage reports
retain the earlier distribution on which they actually ran; they are not
retroactively relabeled as the final build.

### What the measurements reject

The [frozen EIA experiment](status/2026-09-05-forecast-rooms/repair-history-selection.json)
retained 16 warmup origins, 52 held-out origins, 476 actual model executions and
scripted reviews. Protocol checks and portable replay passed. Mean absolute error
was **39.1154** for fixed order, **31.3010** for competent rolling selection,
**31.3010** for admitted-history selection and **37.7804** for the analog ablation.
Both proposed incremental-win criteria failed. Admitted history added no measured
selection benefit over the rolling control, and analog selection was worse.
This uses revised historical EIA data, not established first-release vintages or
prospective financial forecasts. It does not test provider routing.

In the latest complete-job episode, the fresh local run took **1,856.1 ms** for
preparation plus execution, versus **2,256.3 ms** peer wall time. Local latency
won. Peer evidence counts two replicas, 74,116,738 model bytes, 153,888 control
bytes and 5.7 ms of verification. Relay bytes, energy and review cost remain
unknown for that comparison. The separate TURN custody episode cannot fill in
these missing complete-job costs.

The [Chrome benchmark](status/2026-09-05-forecast-rooms/repair-benchmark-chrome.json)
passed exact 100,000-row writes and persistence; the join returned every expected
row with zero mismatches but took **58.1 ms**, failing its unchanged **50 ms**
limit. Canvas measured **60.002 fps**, P99 interval **16.8 ms**. The
[pinned Chromium benchmark](status/2026-09-05-forecast-rooms/repair-benchmark-chromium.json)
also passed writes/persistence but failed the join (**63.4 ms**) and canvas
(**29.302 fps**, P99 interval **51.2 ms**). Earlier benchmark attempts remain
indexed, including losses. The CLI formatter now prints the retained failing
metrics instead of `Error: undefined`; its [replay check](status/2026-09-05-forecast-rooms/repair-benchmark-summary.txt)
is not another benchmark or a performance repair.

### Reploid reuse and retained failures

D4DA's pinned Poolday forecasting package does not export a transport or TURN
service. Reploid separately supplies the issuer now copied unchanged under
[server/vendor/reploid-turn](../server/vendor/reploid-turn/provenance.json), from
revision `3e132d317a118674db34f207f94fd7ae1c7e79b0`, with exact hashes and license.
Reploid's deployed credential endpoint requires its authentication; importing the
forecast SDK never configured a D4DA relay. D4DA now owns the signed room endpoint,
configuration lease and reconnect composition around that retained issuer.

The read-only follow-up found initial-handshake retry lockout, cross-destination
signaling stalls, oversized mailbox responses and duplicate TURN minting. Those
source findings were repaired with actual owner/HTTP regressions. The original
5.7/10 repository score remains historical and has not been recomputed.

Adverse evidence includes the [provider-loss failure](status/2026-09-05-forecast-rooms/repair-rejected-provider-loss.json),
[history-harness failure](status/2026-09-05-forecast-rooms/repair-rejected-history-harness.json),
[network UI-wait/reporting failure](status/2026-09-05-forecast-rooms/repair-rejected-network-harness.json),
[WebKit HTTP/CSP startup failure](status/2026-09-05-forecast-rooms/repair-rejected-webkit-http.json)
and [missing WebKit relay-statistic rejection](status/2026-09-05-forecast-rooms/repair-rejected-webkit-stats.json).
HTTPS fixed the WebKit asset transport; a listener-based oracle now explicitly
accounts for its missing statistic. Neither earlier failure was deleted. The
standalone package probe initially sent noncanonical JSON and correctly failed;
the first TLS probe used an unsupported local OpenSSL option. Their raw
[package](status/2026-09-05-forecast-rooms/repair-rejected-package-probe.txt) and
[TLS](status/2026-09-05-forecast-rooms/repair-rejected-tls-probe.txt) failures remain,
followed by a canonical-request and actual Node TLS verification pass. They were
harness failures, not proved deployment failures.

### Remaining acceptance at that earlier checkpoint

Public relay operation, the configured cloud source/signaling service and its
Hosting rewrites still require deployment verification. The reviewed commands,
ports, credentials, certificate and single-instance mailbox constraints are in
[hosting surfaces](hosting-surfaces.md#room-service-and-turn-deployment). No
public relay, cloud service or Hosting target was published by this work.
The [read-only live route probe](status/2026-09-05-forecast-rooms/repair-live-network-route.json)
at 02:09:45 UTC returned HTTP 200 HTML from `/api/room-network`, rather than the
implemented endpoint's HTTP 405 JSON response to an unsigned GET. The new room
network endpoint is therefore not operating at that public route in this probe.
Physical phones, independent networks/operators, browser disposal/eviction,
browser TURN/TLS and a maintained second model release remain unqualified.
Private sharing remains disabled. History-based provider routing and a useful
incremental history advantage are unproved; the measured model-selection null
result counts against that hypothesis. The retained performance targets above
remain failed. Exactly six gates remain in [TODO](TODO.md).

## Historical implementation evidence: 2026-09-05

| Class | Evidence | Boundary |
| --- | --- | --- |
| Implemented behavior | [Room service](../src/rooms/room.ts), [forecast worker](../src/rooms/forecast-worker.ts), [Doppler executor](../src/rooms/doppler-executor.ts), [peer custody](../src/rooms/peers.ts), [updates](../src/rooms/updates.ts), [review](../src/rooms/review.ts), [complete jobs](../src/rooms/jobs.ts), and [room UI](../src/app/rooms/RoomApp.tsx). | Public sharing is optional. Private rooms cannot delegate. Typed forecast dependency graphs and evidence-informed selection remain incomplete. |
| Passing tests | [Final suite](status/2026-09-05-forecast-rooms/final-full-tests.txt): 80 files, 2,778 passing tests, seven skipped. [Security regressions](status/2026-09-05-forecast-rooms/final-security-tests.txt) cover ungranted result import, known revocations, delayed-signature/reordered/final-mutation cancellation, aggregate costs and atomic evidence failure. [Type checking](status/2026-09-05-forecast-rooms/final-type-check.txt) passed. | Job unit fixtures use a synthetic executor with real signing and room commits; they are not physical GPU proof. Later asset-tooling changes have separate clean-build and rejection checks below. |
| Physical application | [Built application](status/2026-09-05-forecast-rooms/application.json): real EIA history, three baselines, actual signed Chronos-Bolt Doppler Pack, reload, origin-disabled execution and portable export. | Chrome on this Mac; local qualification authority; no forecast-skill claim. |
| Worker/source composition | [Foundations](status/2026-09-05-forecast-rooms/foundations.json): actual DuckDB worker UTF-8/null/metadata handling, corrections, retractions, temporal selection and live bounded EIA source bridge. | The EIA fetch was unchanged. It is not a new source version or historical first-release proof. |
| Physical custody | [Revalidated corruption/recovery](status/2026-09-05-forecast-rooms/peer-custody-revalidated.json): actual WebRTC, two signing providers, corrupt-chunk rejection, provider loss, origin-disabled reconstruction and Doppler execution. Rejected bytes and their room scope are retained in the original artifact directory. | Dev-module composition on three browser contexts, one machine/operator. No independent operators, public NAT coverage or application-host independence established. |
| Connected room | [UI collaboration](status/2026-09-05-forecast-rooms/collaboration.json): invitations, reconstruction, new observation, automatic comparison, immutable earlier run, retrospective review and synchronization. | Synthetic inputs; no financial predictive-value claim. |
| Complete peer execution | [Jobs/local control](status/2026-09-05-forecast-rooms/complete-jobs-and-local-control.json): two complete Doppler executions, all-quantile agreement, original Poolday records, requester acceptance, synchronization/export and fresh local reproduction on the identical frozen run. | Local preparation plus execution: 1,888 ms; peer wall time: 2,226.8 ms. Local latency wins. Replication/preparation are counted; energy, relay traffic and review costs are unmeasured. No capacity advantage established on one machine. |
| Clean installation and distribution | [Clean browser episode](status/2026-09-05-forecast-rooms/clean-jobs-adverse.json) passes the complete UI job/fault journey after `npm ci` and build with no model cache/private key. A [later clean release](status/2026-09-05-forecast-rooms/clean-release-comparison.json) has identical source/public-file inventories and 108 byte-identical outputs, matching the browser-tested output hash. [Install](status/2026-09-05-forecast-rooms/clean-release-install.txt) and [build](status/2026-09-05-forecast-rooms/clean-release-build.txt) logs are retained. | Node/npm/tar on the same Mac. The timestamped build receipt is excluded from its own output inventory. Final asset-tooling changes are covered by paired builds; the browser episode ran the identical distribution outputs, not that later tooling source. |
| Adverse evidence | Retained [base64](status/2026-09-05-forecast-rooms/rejected-large-base64.json), [component lifetime](status/2026-09-05-forecast-rooms/rejected-peer-panel-lifetime.json), [label](status/2026-09-05-forecast-rooms/rejected-form-label.json), [duplicate connection](status/2026-09-05-forecast-rooms/rejected-duplicate-connection.json), and [dev reload](status/2026-09-05-forecast-rooms/rejected-dev-reload.json) failures. | Subsequent passes do not erase rejected episodes. |
| Actual job rejection | [Browser fault episode](status/2026-09-05-forecast-rooms/jobs-adverse.json) rejects a damaged provider receipt, rejects a fully signed disagreeing output, and cancels a missing result without accepting those attempts. Actual worker-returned adapters report Apple / Metal 3, with no unexpected page or worker errors. | The disagreeing output is deliberately injected after actual model execution. It does not establish a physical numerical divergence. Missing-result cancellation does not prove pre-execution or in-flight GPU cancellation; those races have separate unit coverage. |
| Adverse release evidence | The [advert-refresh comparison](status/2026-09-05-forecast-rooms/rejected-advert-refresh.json) failed before the intended disagreement oracle. The [distribution comparison](status/2026-09-05-forecast-rooms/rejected-distribution-mismatch.json) found six extra public diagnostic files. Both are preserved after repair. The [extra-asset check](status/2026-09-05-forecast-rooms/extra-asset-check.json) now verifies build preparation rejects an unexpected public model file. | Diagnostic originals were retained outside the served model under their [retention manifest](status/2026-09-05-forecast-rooms/release-diagnostics-retention.json); required Pack evidence remains in the pinned model archive. |
| External adoption / paid use | Neither established by these repository checks. | Free voluntary retention counts; implementer-operated browsers are not external customers. |

The [evidence manifest](status/2026-09-05-forecast-rooms/manifest.json) contains
report/log hashes and original artifact locations. Earlier reports have limited
source identification; missing evidence is not backfilled. The new
[build command](../scripts/build-rooms.mjs) records source/output inventories,
verifies the prepared package assets, inventories public files, rejects input
changes during compilation and supplies a build receipt to subsequent
collaboration qualifications. [The final receipt](status/2026-09-05-forecast-rooms/final-build-receipt.json)
retains those exact inventories. Earlier reports are not retroactively given
stronger provenance.

The [model distribution](../vendor/forecast-model.json) retains a pinned
33,303,411-byte archive containing model bytes, source provenance, kernels and
release artifacts, with no private signing key. This local qualification release
expires on **2026-10-05**; execution fails closed afterwards. A maintained release
update is necessary before that boundary.

The [read-only background audit](status/2026-09-05-forecast-rooms/repository-audit.md)
scored the initial inspected repository 5.7/10. Its follow-up findings drove
permission, cancellation, atomic evidence, cost-binding and harness repairs.
Those original scores were not recomputed after the fixes. The narrow Poolday
SDK also passed its retained [actual Verification Worker](status/2026-09-05-forecast-rooms/poolday-verification-worker.json)
static checks and [charter check](status/2026-09-05-forecast-rooms/poolday-charters.txt);
those checks are not runtime or adoption evidence.

Remaining gaps include causal admitted-history selection, typed forecast
subscriptions/scenarios, broader complete-job cancellation/provider-loss qualification,
complete network/resource accounting, production source-bridge hosting and
broader host/device qualification. The six gates are not all closed.

## Original audit: evidence classes

| Class | Inspected evidence | Limit |
| --- | --- | --- |
| Implemented source behavior | WebRTC/discovery, catalog, content storage, DuckDB query paths, Arrow transport, charts, plugin data subscriptions, and settlement code exist. | A source path is not proof of a correct complete room or independent network. See [architecture](ARCHITECTURE.md). |
| Passing tests | Four selected Vitest suites: 155 tests passed, exit 0. | WebRTC uses mocked connections; database tests do not establish the actual DuckDB worker composition. This was not the complete test suite. |
| Adverse executed evidence | `npm run type-check` failed, exit 2, at Arrow UTF-8 vector assignments in `src/lib/db_internal.ts`, baseline lines 273 and 277. | A production build was not run. Passing selected tests does not override this failure. |
| Source-traced adverse findings | Response acceptance, serving authorization/signature enforcement, and historical-cutoff gaps described below. | No hostile browser reproduction was performed during this review. |
| Physical hardware / browser / network | No new physical inference, browser benchmark, NAT traversal, independently operated peer transfer, or origin-disabled recovery episode was run. | Existing test definitions do not establish these results. |
| External adoption | No inspected artifact established an unrelated recurring room owner or returning independent contributing operators. | Private commercial and user records were outside the review. |
| Paid use / revenue | None established by this review. | Payment is not a prerequisite for technical qualification or voluntary adoption. |
| Proposed architecture | Forecast rooms, complete historical information sets, resumable multi-custodian artifacts, forecasting runners, continuous forecast updates, and admitted-history selection. | These are requirements, not completed integrations. |

The command output is retained in [baseline checks](status/2026-09-05-checks.md).
No dependency installation, production build, deployment, or model benchmarking
was performed for that review. No runtime code is changed by the specification
update.

## Source-traced blockers

### 1. Verification is not the application acceptance boundary

The mesh response handler attempts packet verification when a packet is present,
but subsequently calls `handleP2PDataResponse` with the separate data arrays even
when verification is absent or fails. A successful packet check also does not
establish that those separate arrays are its exact payload. The pending-request
helper resolves by message ID without enforcing the saved request's series
identity at that point. See [response handler](../src/app/main/controller.ts#L1191)
and [request resolution](../src/app/main/controller.ts#L684).

Required fix: bind request, stream/version, expected digest, sender authority,
and accepted bytes in one fail-closed application path. Exercise the actual
composition, including a valid envelope over different arrays. This document
does not substitute for that fix.

### 2. Sharing and signing enforcement are incomplete

Announcement checks a shareable flag, but the serving handler can answer from
the verified registry, displayed data, or database without an equivalent visible
check in that handler. Receipt signing can return an empty signature after a
missing wallet or signing failure. Packet verification initializes signature
validity to true when no signature is supplied. See
[announcement and serving](../src/app/main/controller.ts#L1143),
[receipt signing](../src/network/transfer.ts#L51), and
[packet verification](../src/network/verified-data.ts#L257).

Required fix: enforce data rights and recipient authority at every serving and
acceptance path; distinguish local unsigned data from admitted shared records;
provide wallet-free peer identity without treating an empty signature as proof.

### 3. Two timestamps do not provide historical information sets

The points table has event and ingest times, but inspected series/ASOF queries
filter/join on event time without selecting the revisions available at a declared
knowledge cutoff. The FRED fetcher uses observation-date bounds and records
current fetch time, rather than selecting source vintages through that interface.
See [schema and queries](../src/lib/db_internal.ts#L108),
[ASOF selection](../src/lib/db_internal.ts#L221), and
[FRED acquisition](../src/data/fetchers/fred.ts#L143).

Required fix: implement the two explicit replay modes in [SPEC](SPEC.md#5-historical-information-sets),
including revisions, retractions, release-time uncertainty, and exact input
snapshots. A later download cannot become evidence that a room had the data
earlier.

### 4. Current hashes and chunks have narrower meaning

The series hash helper rounds timestamps/values into a formatted representation;
it is not an exact file/Arrow byte digest. WebRTC chunking reassembles messages
within a connection; it does not establish persisted reconstruction from multiple
custodians. See [series hashing](../src/network/verified-data.ts#L107) and
[WebRTC framing](../src/network/webrtc.ts#L526).

Required fix: separate raw-byte, semantic-record, and legacy identities, and
implement verified multi-source custody under a trusted manifest. Legacy data
must not receive a new identity or stronger verification label silently.

## What has not been established

A bounded source/test search found forecast-related references chiefly in
imported weather forecasts and catalog content. It did not find a d4da forecast
engine, qualified time-series foundation-model runner, or shared workroom
implementation at this baseline. This is not a claim about every historical
branch.

Reploid was separately inspected at
`7e41c75b8360abd48f3e5d9014cf58aa0f5a19e6`. Its signed control and complete-job
records are candidate reusable boundaries. Its adapter transfer and advertised
reputation fields do not establish d4da base-data custody or admitted-history
routing. No tests or adoption evidence transfer from Reploid to d4da by naming
an integration. Neither a forecasting Doppler Pack nor a Doe advantage was
qualified by this review.

## Evidence to retain during implementation

Each gate in [TODO](TODO.md) must retain its code/package identity, command and
environment, exact inputs/model, comparator, acceptance rules, output artifacts,
cost measurements, missing measurements, and adverse results. A status update
links those artifacts and names whether it proves a helper, real composition,
physical host, or external episode. Do not replace failures with a later passing
summary; append the repair and regression evidence.
