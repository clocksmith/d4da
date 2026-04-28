# 10 - Evidence

## Purpose

Move evidence before the ask closes. Show in-hand, expected, and missing rows
without burying the caveats.

## Slide content

| Evidence row | State in the send deck |
|---|---|
| Doppler Gemma 4 31B Program Bundle | in hand |
| Multi-model coverage | in hand: Gemma 4 (E2B, 31B) + Qwen 3.5 (0.8B, 2B) + Qwen 3.6 27B all use the same Program Bundle shape |
| 31B full-graph `cslc` compile | in hand: Gemma 4 31B 23/23 succeeded, `blocker.class="none"` |
| 27B full-graph `cslc` compile | in hand: Qwen 3.6 27B: 17 of 19 compiled; 2 still skipped |
| TSIR cross-backend canary | in hand: 24/24 across reference, Doe-WebGPU, CSL simfabric |
| Qwen 3.6 coverage | in hand: additional Qwen kernels are bound in Doe |
| TSIR-CSL attention emit | in hand: two-pass-stable softmax, single-PE + kv-axis sharded; 20/20 numerical identity |
| Frozen Doppler reference fixtures | in hand: Gemma `8cc17070fed...`; Qwen `9c57150e98a95f6f...` |
| Hash + budget gates | in hand: `manifest_shape*` hash checks; budget `decision=allow` |
| Bounded multi-token decode chains | in hand: Gemma + Qwen subprocess-isolated receipts |
| Cross-model parity gate | in hand: Gemma + Qwen receipt `verdict=bound` |
| Hardware receipts | hardware: Gemma 31B and Qwen 27B still need WSE runs |
| Speed measurement (tok/s) | hardware: simfabric is correctness-only |

## Visual spec

- Ledger table appears early in the deck.
- Solid border = in hand. Dashed border = ask/downstream. Gray row = typed
  blocker.
- Use `cerebras.orange` only for hardware rows.

## Scope guard

- Do not cite local artifact paths as public links; use the packed bundle or
  GitHub source links for review.
- Do not label KV/decode as proven unless the receipt exists.
- Do not label real-weight pinning as Cerebras execution.

## Evidence sources

- [Doe Cerebras north star](https://github.com/doe-gpu/doe/blob/main/docs/cerebras-north-star.md)
- [Doe Qwen Cerebras north star](https://github.com/doe-gpu/doe/blob/main/docs/cerebras-north-star-qwen.md)
- [Doe Cerebras CSL status](https://github.com/doe-gpu/doe/blob/main/docs/status/cerebras-csl.md)
- [Doe Cerebras evidence bundle](https://github.com/doe-gpu/doe/blob/main/docs/cerebras-evidence-bundle.md)
- [Doppler Program Bundle contract](https://github.com/clocksmith/doppler/blob/main/docs/integration/program-bundle.md)
- Named bundle artifacts (Gemma 4 31B): `r3-1-31b-doppler-reference`,
  `r3-1-31b-l1-dry`, `r3-1-31b-l61-smoke`,
  `r3-1-31b-manifest-compile-sweep`,
  `r3-1-31b-full-graph-compile-attempt`,
  `nightly-tsir-parity-canary`,
  `r3-1-tsir-cross-backend/real-canary-with-transcripts`,
  `r3-1-31b-bounded-decode-integrated`,
  `r3-1-31b-multi-token-decode`,
  `r3-1-31b-real-weight-smoke-extraction`.
- Named bundle artifacts (Qwen 3.6 27B):
  `r3-2-27b-qwen-multi-token-decode`,
  `r3-2-27b-qwen-frozen-doppler-reference` (`fixtureDigest=9c57150e98a95f6f…`),
  `r3-2-27b-qwen-per-kernel-cells`,
  `r3-2-27b-qwen-real-weight-smoke-extraction`,
  `r3-2-27b-qwen-cross-model-parity`.
