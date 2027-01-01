# Work record · 241934 · CS 301 L

The repository was prepared with AI assistance. Local commits identify workspace changes, not personal review or an external release. The named owner is responsible for explaining, verifying and adapting the work.

| Item | Outcome and acceptance | Owner | Depends on | State | Revision |
|---|---|---|---|---|---|
| ARC-1 | Historian can reproduce either deposition. Both hearings, opposite witnesses, full subset proof, exact policy and seeded cases must agree with the checker. | 241934 | starter e1f0e0e | Local checks passed, awaiting review | 7ba4035 |
| ARC-2 | Examiner can record from a phone. A curator must see the result and a historian must be able to freeze a version and inspect the reason. | 241934 | ARC-1 | Automated journeys passed, human review pending | 32782e8 |
| ARC-3 | Operator can recover a publication after node loss. Two independent replicas must agree, writes must reconcile and restore replay must pass. | 241934 | ARC-1, ARC-2 | Local service tests passed, Docker promotion pending | 1678318 |

Done requires an implemented outcome, automated verification with preserved evidence, independent review, green required checks, a published digest, approval and demonstrated recovery. The proposed board transitions are Ready, In progress, Review and Done. Do not mark unperformed steps complete.

## Review of inherited assumptions

- A disputed box can contain multiple false cards. The starter counted false cards, excluding valid witnesses. Count a set of box names. Reconsider only if the allowance is explicitly redefined per card. Check the reference population and the multiple-card test.
- A partial, size-keyed search can merge equally large pools with different answers. Replace it with exact recursion over constraints, credits, usable tests and blank status. Compare all root alternatives against the independent column-first search. Reconsider representation if unconstrained collections exceed memory.
- A cached folio name conflates historical cuts and the live result. Read the authoritative version first and cache derived values by revision, name and version. A single lookup would reduce latency but risks acknowledged writes going stale. Reconsider if database timing dominates and a stronger invalidation protocol is demonstrated.
- The original training gap divisor was 25 and inference used 20. One prediction function now serves evaluation and API. An independent known-input test checks the gap endpoint. All 540 evaluation observations were also sent to the running service. Quadratic features lost on development Brier score.

## AI assistance and review boundaries

AI read the paper, implemented changes, designed independent calculations, executed local tests and drafted documentation. The planner suggestion was checked against a separate unmemoized tree and five seeded small collections. The storage suggestion was challenged with simultaneous opening commands, repeat delivery, historical reads and a separate restore. Browser automation exposed an ambiguous selector, fixed by selecting the navigation link by role. Three moderate npm advisories were retained in evidence/audit.json. Review the dependency upgrade independently before wider use.

The local record is not a peer review. For a human check ask a separate reader to find the old L3 answer and its reason without prompting. Record the difficulty, change and repeat result in evidence/release.txt. The ledger already labels superseded versions, but no independent observation is claimed.

## Release record

Candidate rc-241934 on feature/hearing, inherited tag starter. Use git rev-parse rc-241934 for the exact revision. The test files, observed results and incident data are under evidence. The PDF explains the decisions. Pending evidence includes private board and PR URLs, reviewer, workflow run, approved image digest, Grafana capture, triggered alert and rollback outcome. Record actual values in evidence/release.txt before final packaging.

## Private repository

https://github.com/syedfaraz113/PalimpsestA · issue #1 tracks the acceptance checklist. The hosted baseline e85fce6 and local starter have identical tree a93562564b871b85f288f92975edc1faedfe83e9. The bundle preserves the local work commits. GitHub uses its own commit identifiers. The feature branch is feature/hearing. See evidence/release.txt in the Classroom submission for the remote review reference.

## Staging incident and review

[Run 8](https://github.com/syedfaraz113/PalimpsestA/actions/runs/53098690829) passed the critical scanner and staging gates with both replicas active. The health target was met at 76.92 ms read p95, with zero unexpected healthy failures. The deliberate west outage exposed 20 client timeouts starting at request 200 and one other transport failure at 758. The timed-out opening had no matching journal entry, so the client retried its original key and got 201. The other failures were reads. All 100 journal keys reconciled. ReplicaLost fired and a deliberately broken image was replaced with the prior image, verifying the original publication. The staged image ID was sha256:e83a46c87f3133b269e002228d974c1975e1c6a99da3286596ace9ca3b15c2a1.

The timing suggested long connection attempts and independent worker failure counters. Shorten the connect timeout to 500 ms, share upstream state, suspend a failed destination after the first error and allow at most two upstream attempts. Do not enable replay of already transmitted non-idempotent requests. Allow one second for graceful reload before measuring recovered traffic. Re-run the same exercise and compare raw request results. This is a controlled mitigation, not proof of the exact network cause. The classroom package records the repeat in evidence/release.txt.

## Integrated review candidate · 241934

The user supplied both projects. This revision imports the second workbench, manual rejection diagnostics, revision highlights, minimum proof checker, extra API and browser tests and exact bitmask policy. It preserves the first model and its 1,350 fitting rows. The model metadata test uses that actual fitting split. The independently enumerated decision tree agrees on all opening options. The retained transaction lock, complete original response and per-version cache address cross-replica consistency. TypeORM migrations reuse the vetted SQL under a single migration runner.

During integration the separate browser suite detected 392 pixels of content in a 390-pixel viewport. Reduced Bootstrap row gutters corrected the overflow. Repeated the workflow through publication and frozen comparison. Both earlier failed staging attempts and the pre-merge workloads remain historical context. See evidence/release.txt and evidence/Staging.pdf in the submission for the current commit, measured results and limitations. Independent human review remains outstanding.
