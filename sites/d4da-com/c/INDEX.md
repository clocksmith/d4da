# Index - Doppler -> Doe Cerebras lane -> Cerebras deck

Design-system source for the 13-slide deck served at `d4da.com/c`.

## Table of contents

| # | Title | File |
|---|---|---|
| 01 | Same program, browser to wafer | [`01-cover.md`](01-cover.md) |
| 02 | Quick glossary alignment | [`02-glossary.md`](02-glossary.md) |
| 03 | Why Cerebras needs a different contract | [`03-problem.md`](03-problem.md) |
| 04 | The fit: Doppler plus Doe Cerebras lane | [`04-stack-overview.md`](04-stack-overview.md) |
| 05 | Why the WGSL+JS shape lowers cleanly to CSL | [`05-architecture-mapping.md`](05-architecture-mapping.md) |
| 06 | Component flow: Doppler → host plan → Doe → TSIR → CSL | [`06-component-flow.md`](06-component-flow.md) |
| 07 | Why the usual paths are weaker | [`07-hardware-primer.md`](07-hardware-primer.md) |
| 08 | Identity chain | [`08-hostplan-identity.md`](08-hostplan-identity.md) |
| 09 | How one kernel maps to spatial compute | [`09-rmsnorm-mapping.md`](09-rmsnorm-mapping.md) |
| 10 | Evidence | [`10-evidence-ladder.md`](10-evidence-ladder.md) |
| 11 | Refresh loop | [`11-refresh-loop.md`](11-refresh-loop.md) |
| 12 | Limits and non-claims | [`12-limits.md`](12-limits.md) |
| 13 | Cerebras decision | [`13-cerebras-decision.md`](13-cerebras-decision.md) |

## Color palette

| Token | Hex | Semantic assignment |
|---|---|---|
| `doppler.red` | `#C73E3E` | Doppler product and Program Bundle contract: constrained JS, declared WGSL, manifest, tokenizer, weights, reference transcript. |
| `doe.blue` | `#2B6CB0` | Doe Cerebras lane compiler/lowering surfaces: WGSL IR, TSIR, emitters, HostPlan identity. |
| `doe.lightBlue` | `#90B8DC` | Supporting Doe Cerebras compiler elements. |
| `doe.purple` | `#6B46C1` | Doe Cerebras lane runtime/evidence surfaces: simfabric runner, bundle plumbing, parity binding. |
| `doe.lightPurple` | `#B8A0E0` | Supporting Doe Cerebras evidence elements. |
| `cerebras.orange` | `#F05A28` | Cerebras-owned execution concepts: WSE, PE grid, fabric, SDK run, hardware receipt. |
| `cerebras.light` | `#FDBA8C` | Supporting Cerebras elements. |
| `cerebras.charcoal` | `#252525` | Cerebras labels, wafer outlines, and hardware boundary text. |
| `contrast.gray` | `#64748B` | Alternative stacks and opaque-op contrast. |
| `contrast.light` | `#CBD5E1` | Supporting contrast elements. |
| `neutral.body` | `#4A5568` | Body text and neutral labels. |
| `neutral.bg` | `#F7FAFC` | Slide background. |
| `neutral.line` | `#CBD5E0` | Separators and grid guides. |
| `accent.gold` | `#D69E2E` | Content-addressable identity and hash badges. |

## Layout patterns

| Pattern | Used by | Description |
|---|---|---|
| `ask-cover` | 01 | Decision-first cover with two path cards. |
| `definition-cards` | 02 | Five concise first-encounter term cards. |
| `contrast-contract` | 03, 05 | Side-by-side contract comparison. |
| `merge-flow` | 04 | Doppler product contract and Doe Cerebras lane merging into Cerebras validation. |
| `component-flow` | 06 | Source files and artifacts from Doppler bundle to CSL. |
| `alternatives-table` | 07 | Comparison against ONNX, PyTorch, llama.cpp, compiler IRs, and custom CSL. |
| `identity-spine` | 08 | Horizontal hash chain from source to receipt. |
| `four-pane-kernel` | 09 | WGSL, TSIR, CSL, PE-grid panes for one kernel. |
| `evidence-ledger` | 10 | In-hand, expected, and blocked evidence rows. |
| `refresh-loop` | 11 | Shared identity-spine loop for new bundle -> lowering -> receipt -> hardware run. |
| `limits-list` | 12 | Strict non-claims. |
| `binary-decision` | 13 | Path A vs Path B to one hardware receipt. |

## Persistent visual elements

| Element | Color | Meaning |
|---|---|---|
| Doppler source bundle | `doppler.red` | Constrained JS, declared WGSL, and model identity from Doppler inference product. |
| TSIR four-slot box | `doe.blue` | Axes, bindings, reduction, body op. |
| HostPlan strip | `doe.blue` | Ordered launches, symbols, compile targets. |
| Receipt card | `doe.purple` | Doe Cerebras lane WebGPU/simfabric/parity evidence. |
| PE grid | `cerebras.orange` | Cerebras spatial execution target. |
| Wafer outline | `cerebras.charcoal` + `cerebras.orange` | Hardware validation surface. |
| Hash spine | `accent.gold` | Same-program identity across slides 08, 11, and 13. |

## Slide spec checklist

Each slide must include:

1. Purpose.
2. Slide content.
3. Visual spec with token names.
4. Scope guard.
5. Evidence sources.

The deck is allowed to be future-facing, but slide 10 must separate in-hand
evidence from expected evidence and explicit blockers.
