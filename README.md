# AgentShipMCP

AgentShipMCP gets one React Native or Flutter app submitted to the App Store and Google Play. The app already exists and already builds. This product prepares the store packet, submits it, and watches the result.

This repository is the product and technical specification. It contains no server, no CLI, and no app. The implementation is a later package, installed with one command:

```bash
npx -y agentship-mcp
```

That package is not published from this repo. v1 runs as a local MCP server inside Cursor or Claude Code. There is no account to create and no hosted queue.

## One job

Take a project directory and finish with a store submission that is either accepted, rejected with a concrete fix, or stopped on a missing human step. Everything in the spec serves that job.

## Pipeline

1. **Detect** the project and normalize it to one internal model, whether the app is React Native or Flutter.
2. **Preflight** and block submission on store-breaking gaps.
3. **Screenshot studio** renders exact store sizes from the app's own colors, type, logo, and captures.
4. **Metadata pack** fills every field the store APIs accept, and writes a copy-ready packet for the fields they do not.
5. **Submit** the sealed packet.
6. **Monitor** build and review status until a terminal state, then translate a rejection into a change list.

Launch Kit runs only after approval. It never gates the steps above. See [the spec](docs/SPEC.md).

## Who it is for

A developer who has a React Native or Flutter app, a signing setup they already use, and an App Store Connect API key or a Play Console service account. They want an agent in Cursor or Claude Code to do the store work on that machine.

v1 is built for one app on one machine. It is the wrong tool for a release team pushing dozens of accounts through a hosted queue. That queue is a later opt-in, specified in [the technical recommendations](docs/TECHNICAL_RECOMMENDATIONS.md).

## Anti-jobs

- It does not write, refactor, or design the app.
- It does not compile, code-sign, or invoke EAS, Xcode, or Gradle.
- It does not manage ads, ASO experiments, or custom product pages.
- It does not promise that a review will pass, or how long a review will take.
- It does not post to X or any other network.
- It does not create Apple or Google accounts, and it does not ask for those account passwords.
- It does not file privacy answers the developer has not confirmed.

The full boundary is in [the spec](docs/SPEC.md#anti-jobs) and [decisions](DECISIONS.md).

## Repo map

| Path | What it decides |
| --- | --- |
| [docs/SPEC.md](docs/SPEC.md) | Product contract. Features, gates, v1 scope, anti-jobs. |
| [docs/TECHNICAL_RECOMMENDATIONS.md](docs/TECHNICAL_RECOMMENDATIONS.md) | Stack, MCP tools, data model, milestones. |
| [docs/STORE_DIFFERENCES.md](docs/STORE_DIFFERENCES.md) | Apple versus Google, and what the engine does with each difference. |
| [docs/requirements/snapshot.yaml](docs/requirements/snapshot.yaml) | Normative sizes, limits, and enums. Snapshot `2026-10-18.1`. |
| [DECISIONS.md](DECISIONS.md) | Decisions that should not be relitigated during implementation. |
| [LICENSE](LICENSE) | MIT, as a placeholder. Rationale in [DECISIONS.md](DECISIONS.md). |

## How to use these specs

1. Read [DECISIONS.md](DECISIONS.md) before choosing a library or a shortcut.
2. Treat [docs/SPEC.md](docs/SPEC.md) as the contract. A behavior that contradicts it is a bug.
3. Implement the milestones in [the technical recommendations](docs/TECHNICAL_RECOMMENDATIONS.md#build-order) in order. Each milestone has one job and a check that must pass before the next one starts.
4. Load numbers from [snapshot.yaml](docs/requirements/snapshot.yaml). When the prose and the snapshot disagree, the snapshot wins, and the prose is fixed in the same change.
5. Anything tagged `UNVERIFIED` is not safe to enforce. Clear the tag by reading the linked source, then update the snapshot. The pages behind this snapshot were fetched on 2026-10-18.
6. Keep this repo as documentation. The MCP server belongs in its own package.

## Fact discipline

Store rules change, and two sections of the same Apple page currently disagree about which iPhone screenshot class is required. That conflict is recorded, not smoothed over, in the [snapshot](docs/requirements/snapshot.yaml) and in [store differences](docs/STORE_DIFFERENCES.md). The implementation confirms it against a real App Store Connect draft before a screenshot class can fail a submission.

## License

[MIT](LICENSE) is a placeholder so an engineer can implement from these documents without a license question blocking the first milestone. The MCP ecosystem the server will ship into is predominantly MIT. Replace `LICENSE` before any commercial or source-available release of the implementation. Rationale: [DECISIONS.md](DECISIONS.md).
