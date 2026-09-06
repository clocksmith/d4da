# Forecasting-room technical research

Research date: 2026-09-05. These are primary-source findings and design
implications, not d4da benchmark results. Model releases and terms must be
rechecked and pinned when a runner or source is qualified.

## Forecasting models

| Candidate | Source finding | Qualification implication |
| --- | --- | --- |
| Chronos-2 | The [paper](https://arxiv.org/abs/2510.15821) describes multivariate and covariate-informed forecasting. Official cards list a [120M model](https://huggingface.co/amazon/chronos-2) and a [28M small model](https://huggingface.co/autogluon/chronos-2-small), with Apache-2.0 terms. | Strong reference candidates. Python support does not prove JavaScript, WebGPU, or Doppler support. |
| Chronos-Bolt Tiny | The [official card](https://huggingface.co/amazon/chronos-bolt-tiny) describes a roughly 9M-parameter quantile forecaster with Apache-2.0 terms. | A candidate for a constrained local-runtime experiment; measure parity, context limits, cold start, memory, and output semantics. |
| TimesFM-3 | Google's [31 August announcement](https://research.google/blog/timesfm-3-a-zero-shot-foundation-model-for-multivariate-forecasting/) describes multivariate forecasting. The [current weights license](https://huggingface.co/google/timesfm-3.0-pytorch/blob/main/LICENSE) restricts non-commercial and non-production use. | Useful research comparator when permitted. Free public production is not automatically permitted. Distinguish the repository's code license from checkpoint terms. |
| TimesFM 2.5 | The [official repository](https://github.com/google-research/timesfm) lists 200M parameters, context up to 16,384, an optional quantile head, and XReg covariate support. Code and weights through 2.5 remain Apache-2.0. Rechecked 2026-09-06 UTC. | A Google model candidate for a separate Doppler qualification. Native multivariate TimesFM-3 support does not transfer to 2.5, and neither model currently runs in D4DA. |
| IBM FlowState | The [ICML 2026 publication](https://research.ibm.com/publications/flowstate-sampling-rate-equivariant-time-series-forecasting) studies sampling-rate adaptability; the [model card](https://huggingface.co/ibm-granite/granite-timeseries-flowstate-r1) identifies an approximately 9M-parameter Apache-2.0 model. | A candidate for a general time-series core. It does not remove the need for correct financial calendars, units, or resampling policies. |
| Toto 2 | The [developer announcement](https://www.datadoghq.com/blog/ai/toto-2/) describes a family from 4M to 2.5B parameters. | Broader candidate space, not a reason to ship many unqualified choices. |
| TabPFN-TS | The [official project](https://github.com/PriorLabs/tabpfn-time-series/blob/main/README.md) casts forecasting as tabular prediction with temporal features and covariates. | Include a competent feature-based challenger. Check checkpoint terms and local/cloud execution independently. |

Select one model after comparing it with simple and domain-appropriate baselines.
No parameter count or leaderboard rank establishes financial utility or browser
readiness. Use [fev](https://github.com/autogluon/fev) and
[GIFT-Eval](https://github.com/SalesforceAIResearch/gift-eval) as references for
task definitions, rolling evaluation, and leakage/replication reporting.

## Historical analogs and uncertainty

Recent work makes retrieval an experiment worth isolating:
[RAFT](https://arxiv.org/abs/2505.04163),
[SARAF](https://arxiv.org/html/2606.04135v1), and
[RAEF](https://arxiv.org/html/2608.14054v1) study ways to retrieve or select
historical context for forecasting. Their methods and evaluated datasets differ.
The proposed d4da experiment is narrower: test whether completed, eligible past
episodes improve later held-out forecasts beyond competent analog and
no-retrieval controls at the same budget.

Store the selected episodes, feature transformation, index version, cutoff,
distance rule, and exclusions. Similar-looking price paths are not automatically
economically similar regimes. Future labels, overlapping target episodes, and
features fitted on the full dataset can invalidate the comparison.

Probabilistic outputs need both calibration and sharpness evaluation. A
[time-series conformal prediction survey](https://arxiv.org/abs/2601.18509)
discusses the difficulty of dependent and changing data. Do not promise
distribution-free financial coverage by applying an exchangeability-based
method without establishing its assumptions.

## Data rights and revisions

Use a direct publisher with a qualified use/redistribution basis for the first
room. EIA states its [reuse policy](https://www.eia.gov/about/copyrights_reuse.php),
including exceptions for protected third-party material. Its
[natural-gas revision policy](https://ir.eia.gov/ngs/revisions.html) and
[series definitions](https://www.eia.gov/dnav/ng/TblDefs/ng_stor_wkly_tbldef2.asp)
make source vintages and methodology part of the data contract. Pin the selected
dataset's actual metadata and permissions; a general policy page is not a
complete artifact manifest.

[BLS copyright information](https://www.bls.gov/opub/copyright-information.htm)
provides another direct-publisher starting point. FRED's
[observations API](https://fred.stlouisfed.org/docs/api/fred/series_observations.html)
exposes vintage-related concepts, but its [current terms](https://fred.stlouisfed.org/legal/terms/)
include restrictions relevant to caching, redistribution, and AI use. Do not
treat everything accessible through FRED as freely redistributable model input.
Source terms, dataset rights, derivatives, and checkpoint licenses are separate
qualification inputs.

## Peer transport and collaboration

| Mechanism | Primary documentation | Design consequence |
| --- | --- | --- |
| WebRTC | [Peer connections](https://webrtc.org/getting-started/peer-connections) and [data channels](https://developer.mozilla.org/en-US/docs/Web/API/WebRTC_API/Using_data_channels) | Signaling is separate; STUN/TURN may be needed. Negotiate limits, bound frames, handle backpressure, and count relay costs. |
| Browser lifecycle | [Chrome lifecycle](https://developer.chrome.com/docs/web-platform/page-lifecycle-api) and [storage quotas/eviction](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria) | Tabs and browser storage are not permanent seeds. Persistence requests do not defeat user deletion or every host limitation. |
| WebTorrent | [Project FAQ](https://webtorrent.io/faq) | Browser participants need compatible WebRTC peers; native BitTorrent participation does not automatically supply a browser swarm. |
| Hypercore | [Authenticated log documentation](https://docs.pears.com/reference/building-blocks/hypercore/) | Signed append-only logs and sparse block retrieval are useful references. Browser compatibility and d4da semantics still require qualification. |
| Automerge | [Concepts](https://automerge.org/docs/reference/concepts/) and [network sync](https://automerge.org/docs/tutorial/network-sync/) | Reuse collaboration mechanisms for notes/presence where useful. CRDT convergence does not decide numerical truth or permissions. |
| Yjs WebRTC | [Provider implementation](https://github.com/yjs/y-webrtc) | Existing room synchronization is useful, but connection limits and topology still matter. Do not build a global full mesh by assumption. |
| Canonical records | [RFC 8785](https://www.rfc-editor.org/rfc/rfc8785) | A specified canonical JSON representation supports reproducible hashing. It requires conformance vectors and is not interchangeable with every function called canonicalize. |

The selected product contract is in [SPEC](../SPEC.md). These references justify
testing a portable, collaboratively maintained investigation. They do not
establish novelty, independent participation, a peer cost advantage, forecast
skill, or a network effect.
