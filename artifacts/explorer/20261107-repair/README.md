# Explorer repair evidence

The final local production preview is [production-preview/receipt.json](production-preview/receipt.json):
20 checks, zero page errors, desktop 1280×900 and phone viewport 390×844 in installed
headless Chrome. The test uses the real app and canvas, actual retained publisher
captures, and a labelled FRED HTTP fixture for failure/cache/race testing. This does
not qualify physical phones, live provider availability, forecasting or WebRTC peers.

Commands:

```sh
npm run type-check
npx vitest run src/app/main/__tests__/chart-time.test.ts src/app/main/__tests__/format.test.ts src/app/main/__tests__/analysis.test.ts src/app/main/__tests__/data-policy.test.ts src/data/__tests__/captured-series.test.ts src/data/__tests__/seedLoader.test.ts src/data/fetchers/__tests__/wikipedia.test.ts
npm run test:design
npm run build
EXPLORER_URL=http://127.0.0.1:5195/ EXPLORER_RECEIPT_DIR=artifacts/explorer/20261107-repair/production-preview node tests/explorer.smoke.mjs
```

95 unit checks and five design checks passed. TypeScript and the app build passed.
The browser test does not start a model or change services.

## Retained adverse evidence

- `receipt.json`: partial run stopped on comparison reload. Vite's clean-path
  middleware compared the complete URL including query parameters; fixed to match
  the pathname and retain the query.
- `after-query-fix/receipt.json`: partial run stopped on two-source search. The
  earlier search combined multiple results from the first clause and truncated the
  second. Fixed to select a supported result from each comparison clause; the final
  query explicitly identifies the available Open-Meteo series.
- `search-selection/receipt.json`: 16 checks passed after those repairs.
- `lifecycle/receipt.json`: 19 checks passed with origin/cache/race coverage.
- `expanded/receipt.json`: 20 checks passed after the four additional captures.
- Capture preparation initially rejected USGS metadata because the response omits
  `count`. The parser now accepts an absent count but still checks a present count,
  status, first-page offset, non-exhausted 20,000-result limit, unique event IDs and
  magnitude/type. All 8,559 retained events were included in 365 daily buckets.
- Type checking caught a missing `LoadingFour` import after simplifying the main
  page. Restored the import used by the lazy System panel and reran TypeScript.
- The Wikipedia test assumed local-midnight dates. The fetcher and expectation now
  use the publisher's UTC dates explicitly.

Raw source responses are retained, compressed, under `public/explorer-data/`;
`src/data/explorer-captures.json` records their exact hashes and reductions. The
current chart is never replaced by a partial or unavailable comparison.

## Public deployment

[deployment.json](deployment.json) records the live source/output/seed hashes.
The artifact was built before the source commit was made; its recorded parent is
`290800a`. Every tracked source file in that artifact was independently matched
against committed `d81b6b5` before deployment. Concurrent World/Atlas and internal
benchmark edits were excluded from this app artifact.

[live/receipt.json](live/receipt.json) records all 20 checks passing at
https://data.d4da.com/, with zero page exceptions. Actual hosted build and seed
bytes matched the checked local artifact. Only Firebase `hosting:app` in `binesc`
was deployed; no runtime provider, source service image or World hosting deployment
was started by this repair.
