# Candidate room type: Reploid Research Room-1

Status: candidate idea, not adopted. Recorded 2026-12-11 when Reploid removed its
`/room-1` page. Owner's words: it "belongs in d4da, not reploid". Nothing here
changes the [six implementation gates](../TODO.md), and no code was ported.

## What it was

Reploid's Research Room-1 let a person ask a bounded research question about a
public protein sequence and keep the result as signed research records:

- a public sequence, a chosen model and a short label;
- a required question, plus bounds: conditions, the observation that would
  resolve it, the decision it informs, scope, exclusions and known unknowns;
- publication to the room as an explicit step, separate from ordinary model runs.

Its prospective protein-annotation pilot was archived as inactive. Unit tests
covered the room model and projection; no user journey or browser check covered
the page.

## Why it fits d4da

The shape matches a d4da room: open a question, add evidence, compare results,
share or fork, and reproduce every update. The bounded-question fields map onto
d4da's distinction between observations, forecasts and scenarios.

## What does not carry over

- Data: d4da rooms are built around time series; Room-1 worked on protein sequences.
- Stack: Reploid's page was imperative DOM over Reploid's host records. Adopting
  the idea means a new implementation under d4da's own contracts, not a port.

## Source

Last Reploid revision with the page:
[`333a974d5dd6dadc4124a01e49af6914fa438131`](https://github.com/clocksmith/reploid/tree/333a974d5dd6dadc4124a01e49af6914fa438131/apps/poolday-ui/src/features/rooms)
(also `apps/poolday/host/decisions/rooms.js` and
`apps/poolday/ui/pool-home/room-projection.js` at that revision).
