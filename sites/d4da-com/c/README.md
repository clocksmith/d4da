# Doppler -> Doe Cerebras lane -> Cerebras deck

This directory is the canonical source for the 13-slide Cerebras-facing deck
served at `d4da.com/c`. It is a strategic evidence deck, not a broad internal
architecture explainer.

## Core story

> Doppler is the inference product: browser-native WebGPU execution, kernels,
> KV cache, sampling, generation, and an OpenAI-compatible surface. Its Program
> Bundle packages Gemma 4 31B as a closed contract: constrained JS, declared
> WGSL, execution graph, weights, tokenizer, prompt, and reference transcript.
> The Doe Cerebras lane lowers that same contract to HostPlan, CSL, SDK runs,
> and receipts for Cerebras.

In this deck, **Doe** always means the **Doe Cerebras lane**: the retargeting
and evidence slice inside the Doe repo. It does not mean the whole Doe project
or its Dawn-replacement runtime. The one broader Doe capability this deck may
use strategically is TSIR's shared semantic emitter surface: reference
interpreter, WebGPU, MSL/Metal, SPIR-V/Vulkan, DXIL, and CSL can all be used to
cross-check the same kernel semantics. In this deck that is a correctness and
debugging lever, not a deployment claim.

## The strategic claim

Doppler and the Doe Cerebras lane are a strong fit for Cerebras because they
preserve the three things spatial compute needs:

1. **Body shape:** Doppler keeps model execution in explicit JS orchestration
   and declared WGSL kernels; the Doe Cerebras lane turns supported kernels
   into axes, bindings, reductions, launch symbols, tensor ownership, and
   Cerebras placement facts.
2. **Program identity:** every receipt can be tied back to the same bundle:
   manifest hash, execution graph hash, WGSL digests, weight/artifact hashes,
   tokenizer, prompt, and reference transcript.
3. **Independent semantic oracles:** supported TSIR kernels can be checked
   outside Cerebras against the reference interpreter and ordinary GPU
   backends before the same semantic body is sent through CSL.

That is the disadvantage for ONNX-shaped graphs, eager PyTorch traces,
llama.cpp-style backend kernels, and one-off CSL rewrites: they can be useful,
but they do not naturally carry same-program identity, exposed body shape, and
cross-backend semantic checks into Cerebras validation.

The phrase "raw JS + raw WGSL" means "the source program is still visible and
hashable," not "the Doe Cerebras lane runs arbitrary JavaScript." Doppler's
Program Bundle constrains host JS, disallows undeclared dynamic imports, emits
a reachable WGSL closure, and fails closed on undeclared kernels.

## Slide contract

Every slide uses five strict sections:

- **Purpose** - why the slide exists.
- **Slide content** - exact visible content.
- **Visual spec** - required layout and color ownership.
- **Scope guard** - what the slide must not imply.
- **Evidence sources** - GitHub source links or named bundle artifacts.

Avoid tentative wording such as "might show" or "could be." This markdown is a
rendering contract for the HTML deck.

`index.html` is the shipping artifact and the visible source of truth. The
markdown files keep the slide contract readable beside it.

## Deck index

| # | Title | Job |
|---|---|---|
| 01 | Same program, browser to wafer | Lead with the decision requested from Cerebras. |
| 02 | Quick glossary alignment | Define Program Bundle, CSL, TSIR, HostPlan, and simfabric inline. |
| 03 | Why Cerebras needs a different contract | Explain why spatial compute needs exposed body shape. |
| 04 | The fit: Doppler plus Doe Cerebras lane | Show how Program Bundle identity, spatial lowering, and independent semantic oracles compose. |
| 05 | Why the WGSL+JS shape lowers cleanly to CSL | SIMT-explicit primitives that map mechanically to CSL. |
| 06 | Component flow: Doppler → host plan → Doe → TSIR → CSL | Left-to-right pipeline naming each source file at every stage. |
| 07 | Why the usual paths are weaker | Compare ONNX, PyTorch, llama.cpp, and one-off CSL rewrites. |
| 08 | Identity chain | Show where identity enables two-way parity sanity, not just traceability. |
| 09 | One kernel maps to spatial compute | Use `rms_norm` as the concrete body-shape example. |
| 10 | Evidence | Move in-hand/expected/missing evidence early. |
| 11 | Refresh loop | Explain why new evidence is cheap and cross-checkable from a complete Doppler contract. |
| 12 | Limits | Keep the pitch honest about what multi-backend evidence does and does not prove. |
| 13 | Cerebras decision | End with Path A vs Path B. |

## Color ownership

- Doppler product and Program Bundle contract: `doppler.red`.
- Doe Cerebras compiler/lowering: `doe.blue`.
- Doe Cerebras evidence/runtime plumbing: `doe.purple`.
- Cerebras hardware, PE grids, SDK, and wafer: `cerebras.orange` and
  `cerebras.charcoal`.
- Identity hashes: `accent.gold`.
- Alternatives/contrast: `contrast.gray`, not Doppler red.
