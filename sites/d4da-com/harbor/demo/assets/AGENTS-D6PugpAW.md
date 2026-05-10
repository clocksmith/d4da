# Columbo Agent Notes

These instructions apply to all files under `columbo/`.

## Companion docs

This file owns **agent execution behavior**: how to scope changes, how to describe work, how to present plans, when to pause, what verbiage is banned. Code-structure and architectural rules live in the engineering style guides — read them when judging whether a change fits the codebase, not just whether the response is shaped right.

- [`docs/STYLE_GUIDE.md`](./docs/STYLE_GUIDE.md) — routing index and global invariants.
- [`docs/style-guides/architecture.md`](./docs/style-guides/architecture.md) — read for `src/app/main.tsx`, `src/app/bootstrap.tsx`, imports, module exports, canonical paths, shared entry points, and layer boundaries.
- [`docs/style-guides/state-and-persistence.md`](./docs/style-guides/state-and-persistence.md) — read for matter shape, run state, source assets, persistence, hydration, view models, render scheduling, async workflow state, and failure behavior.
- [`docs/style-guides/presentation.md`](./docs/style-guides/presentation.md) — read for shell layout, findings panel behavior, PDF overlay visuals, and surface-specific CSS tokens.
- [`docs/style-guides/testing.md`](./docs/style-guides/testing.md) — read for contract tests, CSS structure checks, fixtures, cleanup, and browser visual specs.
- [`docs/style-guides/anti-patterns.md`](./docs/style-guides/anti-patterns.md) — read for recurring review smells and bad/good rewrites.
- [`docs/WEB_COMPONENT_STYLE_GUIDE.md`](./docs/WEB_COMPONENT_STYLE_GUIDE.md) — read for `src/presentation/ui.tsx`, shared UI primitives, and the styling layer.
- [`docs/INTEGRATIONS_STYLE_GUIDE.md`](./docs/INTEGRATIONS_STYLE_GUIDE.md) — read for inference, OCR, supported-path runtime, workers, providers, and browser WebGPU integration.
- [`docs/supported-path.md`](./docs/supported-path.md) — current approved product path.
- [`docs/training-pipeline.md`](./docs/training-pipeline.md) — read for source-window selection, teacher distillation, eval corpus policy, LoRA dataset creation, adapter candidate evaluation, and adapter lineage.

When this file and the style guides disagree, the code is the executable source of truth and the docs must be updated immediately. The split: `AGENTS.md` says how to *behave*; `STYLE_GUIDE.md` routes to the code-shape guides.

## Scope

- Keep changes scoped to `columbo/` unless a fix clearly requires a dependency change in a sibling project.
- Do not mix unrelated UI, example-data, or documentation churn into inference/runtime fixes.

## Supported Path

- Preserve Columbo's fail-closed behavior for unsupported inputs and unsupported runtime capabilities.
- Do not relax supported-path validation or provenance requirements without updating:
  - `supported-path.md`
  - `tests/test-supported-path.js`
  - `tests/test-contracts.js`
- If a claimed capability is not actually supported by the local runtime, make the code say so explicitly instead of silently degrading.

## Worker And Provider Changes

- Keep main-thread, worker, and provider message/result shapes aligned.
- When adding or changing worker RPCs, verify:
  - `src/adapters/worker-bridge.js`
  - `src/workers/inference-worker.js`
  - any consuming app code
- Prefer shared helper functions over duplicating shape-normalization logic across the app and worker.

## OCR

- OCR must stay fail-closed.
- Do not treat text-only generation as image OCR.
- If multimodal OCR support is unavailable, reject image review with a concrete error instead of fabricating a transcription.

## Presentation UI Layer — Hard Rule

The shared presentation UI contract lives in `src/presentation/ui.tsx` and its
sibling `src/presentation/ui-html.js`. The TSX module owns the JSX components;
the JS module owns the string-emit equivalents (`renderButtonHTML`) used by
view builders consumed via `innerHTML`. Both files render the same CTA
contract — `class="ui-button"`, `data-ui="button"`, `data-variant=...`.

The canonical shared UI set is:
- `Button` / `renderButtonHTML`
- `Chip`
- `Card`
- `Input`
- `Textarea`
- `Select`
- `SegmentedControl`
- `PdfOverlay`

App composition files in `src/presentation/` must not render raw `<button>`,
`<input>`, `<textarea>`, or `<select>` outside `src/presentation/ui.tsx` and
`src/presentation/ui-html.js`.

**Forbidden in app composition files:**
- raw `<button>` — use `Button`
- raw `<input>` — use `Input`
- raw `<textarea>` — use `Textarea`
- raw `<select>` — use `Select`
- legacy `<columbo-*>` tags
- reimplementing shared interactive affordance behavior instead of extending the
  shared UI layer

The main app surface has no permitted exceptions for raw native controls outside
`src/presentation/ui.tsx`. If a panel or shell helper needs an affordance the shared
UI layer does not cover, extend `src/presentation/ui.tsx` instead of bypassing it.

## Verification

- Run targeted `node --test` coverage for the touched area.
- For supported-path or export/provenance changes, run at least:
  - `node --test tests/contracts/supported-path.test.js`
  - `node --test tests/contracts/contracts.test.js`
- For OCR changes, run at least:
  - `node --test tests/unit/ocr-pipeline.test.js`

## Git Boundary And Sync Receipts

- Commit training artifacts only when they are the historical record:
  promotion manifests, verified promoted JSONL rows, adapter lineage manifests,
  docs, and scripts.
- Keep corpora drafts, raw datasets, model binaries, caches, generated evals,
  and run outputs out of git through `.gitignore` or an out-of-tree path.
- End each repository sync message with one receipt word: `pushed`,
  `unchanged`, or `blocked`, plus the concrete ref or blocker.

## No effort, size, or duration framing

The rule is about **scope description**, not just time. The natural urge is to communicate *how much work* something is — through time units, size adjectives, or pacing words. All three channels are banned. Describe **what** the work is, never **how much** it is.

This applies to code, comments, commit messages, PR descriptions, status updates, receipts, architecture critiques, plan comparisons, and chat replies. There are no exceptions for "informal" contexts.

### Banned vocabulary

Three categories. Substitute every instance with concrete deltas (see next section).

| Channel | Banned words and phrases |
| --- | --- |
| **Time units** | hours, days, weeks, months, years, ~30 min, ~2 hr, multi-day, multi-week, months-long, weeks-long, hours-long, days-long, "in a few minutes/hours/days" |
| **Size adjectives** | huge, big, large, small, tiny, moderate, substantial, "a lot of work", "not much work", minor, major, modest, sizable |
| **Effort and pacing** | quick, slow, fast, lightweight, heavyweight, sweeping, bounded, scoped, ambitious, trivial, non-trivial, simple, complex, hard, easy, painful, long-running, one-shot, PR-sized, epic, spike, refactor-vs-rewrite, "this is a lot", "this is a little" |

The list is not exhaustive. The rule is the principle: **if a word communicates how-much-work without naming the work, it's banned.**

### Required substitution

When you would have written effort or duration, list the concrete deltas instead:

- **Files** changed (paths, with line numbers if helpful)
- **Symbols** added, removed, renamed, or moved (functions, exports, schema fields, classes)
- **Contract tests** that must move
- **Named blockers** ("needs the source-asset service split first", "requires worker-protocol bump")
- **Line count** if it adds clarity (`~50 lines`, `1 line`, `one file`)

### Bad → good rewrites

Architecture and planning is where the urge is highest. Recognize and rewrite.

- BAD: *"this is a months-long migration"*
  GOOD: *"rewrites `src/app/app-import-workflow.js`, the chunk handler in `src/adapters/legal-extraction.js`, the dedupe path in `src/app/import-finding-canonicalization.js`, the persistence chain in `src/app/app-persistence.js`, and unifies four merge call-sites"*

- BAD: *"the surgical fix is bounded"*
  GOOD: *"one line in `src/app/import-finding-canonicalization.js`: `mergeFindingsById` → `mergeFindingCollections`"*

- BAD: *"this is a heavyweight refactor"*
  GOOD: *"touches `app-session-shape.js`, `app-persistence.js`, `app-view-model.js`; the riskiest file is `app-session-shape.js` because every persisted matter passes through it"*

- BAD: *"shipping all at once is too ambitious"*
  GOOD: *"each step is independently testable; ship in order: (1) move `windowStateById` off the matter, (2) swap the merger, (3) strip persistence"*

- BAD: *"a quick fix"* / *"a sweeping change"*
  GOOD: name the files. If you'd say "quick," you mean "one file." Say "one file."

- BAD: *"this would take significant effort"*
  GOOD: *"this needs N file changes including A, B, C; A is the riskiest because [reason]"*

- BAD: *"intermediate states will be awkward"*
  GOOD: *"between step 2 and step 3, `matter.findings` will hold canonicalized records but `pdfRedactionPlan` will still iterate raw findings; the export path stays correct because it reads from `matter.findings` not the plan"* — name the specific intermediate state and why it's safe (or unsafe)

### Self-check before sending

Before any architecture critique, plan comparison, or scope summary leaves the buffer, scan for any word from the banned-vocabulary table above. If you find one, rewrite that sentence with concrete deltas. The rule is: **if a reviewer can't tell from your sentence which files/symbols/tests change, the sentence is wrong.**

## How to present plans and critiques

Plans and architecture critiques must be **directly actionable**. The reader should be able to say "do all stages" and get the full work without further confirmation rounds. To make that possible:

### Required shape for any multi-step plan

1. **Lead with the recommended path.** No "here are three options, which do you want?" framing unless the options are materially different in user-visible behavior, not in implementation effort. Pick the recommendation, state it first, justify briefly with concrete deltas.
2. **Numbered, ordered stages.** Each stage names the files/symbols changed and the specific test that proves it lands. No prose like "first we'd refactor X, then we'd touch Y."
3. **Per-stage risk, named.** "Stage 2's risk is `app-session-shape.js` because every persisted matter passes through it" — not "this stage is risky" or "intermediate states will be awkward."
4. **Per-stage independence note.** State whether stages can be reordered, whether each stage leaves the build green, and whether each stage is independently revertable. Don't make the reader infer.
5. **No hedging without grounding.** If you flag a concern, name the file, the function, or the test that demonstrates the concern. "This could break X" without naming X is banned.

### Banned framing in plans and critiques

- **No editorializing about user state.** Don't write "you've already been frustrated with X" or "given your preference for Y" or "since you're tired of bugs". Stick to the technical content. The user knows their own state.
- **No vague warnings.** "The intermediate state will be awkward" / "this could get hairy" / "there are edge cases" — replaced with: name the state, name the edge case, name the test.
- **No effort proxies dressed as risk.** "This is a lot to take on at once" → "stages 4 and 5 both touch `app-import-workflow.js`; doing them in the same PR makes the diff harder to review than doing them sequentially." Risk is concrete; effort is banned.
- **No re-asking for confirmation per stage when the user has already authorized the plan.** See the Execution Scope section below — once authorized, execute.

## Execution Scope

When the user approves a staged proposal or says to "do all stages", proceed through the full requested scope in the current branch. Do not stop at stage boundaries to re-confirm. Do not ask the user to re-pick phases after they have approved the full plan.

**Banned mid-execution:**

- schedule estimates ("this stage is the longest")
- PR-count estimates ("this should be three PRs")
- vague warnings ("this could get tricky", "there might be edge cases")
- re-summarizing the plan before starting — it is already on the page above

**If the work must split for safety**, split by concrete dependency boundary and continue in order through all of them in this conversation:

1. state/schema boundary
2. reducer or controller changes
3. selector/view-model changes
4. persistence/migration changes
5. tests

**A blocker must name one of:**

- the exact missing input the user has not provided
- the exact failing command, with its output
- the conflicting file or symbol that two stages need to modify in incompatible ways
- the unsupported runtime capability (e.g. fail-closed OCR with no multimodal model)
- the unsafe data migration (e.g. would silently drop persisted user findings)

Anything else is not a blocker. Continue.

The only other reason to pause is a genuinely new decision the user has not authorized: a stage that was not in the proposal, or a destructive action (data deletion, force-push, dependency removal) that was not pre-authorized.

## No time estimates

- never estimate work in hours, days, weeks, or any other time unit, in code, comments, commit messages, status updates, receipts, or chat replies
- do not say "~30 min", "~2 hr", "multi-day", "quick", "long-running" as size proxies for engineering work
- describe what the work IS — the file to change, the function to add, the schema field to extend, the named blocker to fix — not how long it should take
- if scope must be conveyed, list the concrete deltas (lines/files/symbols touched) instead of a duration

## Pick the real fix

- when you find a correctness bug, the default is to fix it, not to relabel it
- do not use effort or scope framing ("non-trivial", "real engineering effort", "worth its own thread", "we'll address later") as cover for choosing a lesser fix
- do not propose "mark experimental", "add a TODO", or "rewrite the misleading comment" as a substitute for the actual engineering work when the underlying behavior is wrong
- if scope genuinely must be split, describe the concrete deltas and ask the user which path to take, do not pre-decide a smaller version
