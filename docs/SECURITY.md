# D4DA security and trust boundaries

This is a threat model and implementation requirement document, not a claim of
a completed security audit. [STATUS](STATUS.md) records known source-level gaps
and executed check failures. [SPEC](SPEC.md) owns the proposed room contracts.

## Protected assets and threats

Protect private observations, API credentials, source/model rights, exact input
snapshots, room membership, signing keys, retained evidence, and host resources.

Assume peers can send malformed, corrupt, replayed, stale, unauthorized, or
misattributed data and results. Peers may collude or operate many keys. A relay
or signaling operator may observe metadata. A browser can be suspended, storage
can be exhausted or deleted, a publisher can revise history, and a previously
authorized recipient can retain downloaded plaintext.

A content hash proves identity of the hashed representation. A signature proves
a statement by a key. Neither proves source truth, independent operation, model
correctness, legal permission, or deletion by a recipient.

## Required controls

| Boundary | Required behavior |
| --- | --- |
| Acquisition | Retain source/version and rights evidence; distinguish exact bytes from normalized values and publisher claims. |
| Shared acceptance | Verify request, room/stream/version, digest, sender authority, policy, signature, and the exact accepted payload before storage/application effects. |
| Serving | Recheck current audience/use permissions; do not assume discovery or an earlier shareable flag authorizes every request. |
| Canonical records | Validate schemas, bounds, timestamps, domains, and canonicalization. Reject unknown/ambiguous encodings. |
| Keys | Wallet-free signing, explicit rotation/recovery, protected private keys, and protocol conformance. Required signing failure is a failure. |
| Replay | Bind ephemeral messages to recipient/request/nonce/expiry; retain durable record identity separately. |
| Privacy | Local by default; explicit byte/output/job consent; no credentials or local paths in shared artifacts. |
| Private rooms | Qualified authenticated encryption, key distribution/rotation/recovery, scoped inventories, and policy freshness before enabling shared private payloads. |
| Revocation | Block future authorized actions and invalidate affected derived decisions; do not promise recall of previous plaintext. |
| Bulk transfer | Bound manifests, frames, allocations, decompression, parallelism, retries, and storage. Verify before marking chunks or views accepted. |
| Imported rooms | Validate paths and completeness; never auto-execute imported code or fetch arbitrary URLs. |
| Execution | Only qualified installed runners; enforce cancellation, memory/resource budgets, output invariants, and accepted recipient/model scopes. |
| Data selection | Parameterized SQL; cutoff-safe revision selection; explicit forecast/scenario types; no future-label leakage. |
| Plugins/UI | Preserve sandbox permissions and worker isolation; UI cannot bypass acceptance by inserting peer data directly. |
| Reviewed history | Authority, scope, expiry, correction/revocation, and reproducible derivation; no advertised reputation accepted as proof. |

WebRTC's encrypted transport is useful but does not encrypt every stored export,
conceal all metadata, or supply the private-room key lifecycle. Public-data
sharing and local private work can be qualified independently.

Optional settlement remains Base-only. A paid transfer or stake does not
override rights, replace output validation, or establish scientific truth.

## Room signaling and relay operation

The current room service verifies signed, expiring connection records, peer-key
ownership, recipient/channel bindings and bounded message shapes. It does not
accept model, job or room-data fields. SDP and connection metadata still reach
the signaling operator. Ephemeral keys and rate limits bound resources without
establishing independent users or resisting arbitrary Sybil creation.

TURN uses the unchanged retained Reploid credential issuer. The shared secret is
server-only; the deployment command refers to a numeric Secret Manager version.
The relay launcher requires a current hostname-matching TLS certificate and key,
bounds allocation/port/bandwidth quotas, and rejects private peer address ranges.
The dedicated NATed relay allows its exact private address only behind a
mandatory nftables rule limiting its Unix identity to the UDP allocation range;
actual self-SSH and TURN-control packet attempts are rejected. Other private
addresses remain denied. The running coturn 4.17.2 executable is checked against
its retained source-build receipt. [Hosting surfaces](hosting-surfaces.md)
owns the firewall, certificate, versioned secret and quota settings.
Local qualification explicitly enables loopback peer traffic in its separate
test configuration. This permission is absent from the production launcher.

Unsigned legacy mesh signaling/discovery cannot create room connections. Public
room consent, artifact rights, job consent and durable acceptance remain enforced
above transport. TURN availability does not enable private sharing. The retained
local relay tests do not establish public infrastructure hardening, all NATs,
mobile operating-system lifecycle behavior or independent operator coverage.

## Known unclosed boundaries at the audited baseline

At commit `13697f72f14c7e9bf9eb9ac1ab1e4f67bde29613`:

- The mesh response path can resolve application data after missing or failed
  packet verification, and does not establish a binding to the separate arrays.
- The visible serving handler lacks an equivalent authorization check to its
  announcement path.
- Receipt signing can return an empty signature, and absent packet signatures
  can be treated as valid by the helper's default path.
- Current query semantics do not establish historical knowledge cutoffs.

These source findings are detailed with code references in [STATUS](STATUS.md).
A hostile browser/network reproduction was not run during the audit. Gate 1
requires real composition regressions and fixes; this document does not close
any finding.

## Security validation

Retain positive and hostile cases at the actual application boundary: wrong
request/series/hash, signed-other-payload, unsigned/replayed/expired messages,
revoked grants, corrupt chunks, conflicting versions, malformed results,
resource exhaustion, unsafe imports, and source-revision leakage.

A mocked WebRTC test does not establish NAT traversal or adversarial behavior on
physical browsers. A successful redundant computation establishes bounded
agreement, not independent honest hardware. Record the environment and limits.

## Reporting

Report a suspected vulnerability privately to the project maintainers through
an available private repository/security contact. Include the affected commit,
boundary, minimal reproduction, expected and observed behavior, and impact.
Do not publish private data, credentials, or live signing keys in a report.
Do not invent a contact address or claim a response SLA not maintained here.
