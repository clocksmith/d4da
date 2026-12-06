# vanilla-web-starter runtime (copied, pinned)

`dom/` is a byte-for-byte copy of the DOM runtime from the Deco `vanilla-web-starter` repository:
its plain JavaScript modules (`.mjs`) and their declaration files (`.d.mts`). `dom/UPSTREAM.json`
records the starter commit and a SHA-256 for every file.

- Do not edit these files. Change the starter, then run `npm run sync:vanilla-starter`.
- `npm run verify:vanilla-starter` (run in CI) fails if a copied file differs from the manifest.
- `scripts/vendor-dom.mjs` is the starter's `tool/vendor_dom.mjs`, copied and hash-checked the same way.
- Import from `dom/index.mjs`. TypeScript reads the types from the sibling `index.d.mts`.

First user: the network monitor's Storage tab, `src/dash/storage/`.
