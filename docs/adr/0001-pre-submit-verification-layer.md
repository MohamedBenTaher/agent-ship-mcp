# Pre-submission verification layer over the approved submission path

Status: accepted (2026-10-23)

AgentShipMCP keeps its existing flow: prepare a packet, review the exact content hash, record an approval, then submit live with the developer's credentials. This ADR adds an independent, read-only verification layer before that approval: `verify` compares packed intent against store state and the current snapshot and returns one acceptance-readiness report. The reason is that preparation checks answer "is the packet internally valid", while a real rejection often comes from the gap between what the packet says and what the store already holds — a different app version, a different bundle, a listing changed in the console, or a rule the snapshot has since moved. Verification answers that question without writing to either store, so it can run before the review page and before any live call, and it cannot disturb the approval gate it informs.

## Considered options

- **Replace live submission with generated fastlane plans.** Rejected: the live path is already implemented, tested with a mocked HTTP client, and gated by a hash-bound human approval. Delegating transport would discard that work and reopen an already-closed product question.
- **Fold these checks into preflight.** Rejected: preflight is a pure function of the packet. It cannot see live store state, and it never should need credentials.
- **Do nothing; rely on submit failures.** Rejected: a rejected submission costs a review cycle, while a read-only mismatch is knowable before the approval.

## Consequences

- `verify` needs store reads: the Apple reader is a live read behind credentials and `AGENTSHIP_ALLOW_LIVE_READ=1`; recorded payloads behind `AGENTSHIP_STORE_FIXTURES` cover offline tests and evidence runs. The Play reader does not open an edit (a write), so Play state is reported as unreadable unless recorded.
- Verification findings report their source (`packet`, `snapshot`, `live`) so a person can tell what was measured from what was asserted.
- The corpus harness scores documented rejection causes and false blockers on a dated app set. Its fixture corpus is a regression gate; the real-app table is Gate 1 evidence and is not a substitute for a human trial.
- None of this changes the submit gate, the review page, or the live-store write path. If verification and an approval disagree, the approval still decides; verification only informs it.
