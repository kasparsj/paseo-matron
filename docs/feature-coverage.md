# Matron functionality in Paseo

This is a scope assessment of the [original three-phase roadmap](ROADMAP.md) on 16 December 2026. The [Phase 1 trial](phase-1-results.md) passed in an isolated Ubuntu environment. No production deployment was tested. The [reuse experiment](standalone-probe.md) tested code in isolation. The counts below describe planned behavior, independent of how much source code can be included.

## What a user can expect

| Workflow | Phase 1 trial | Target after phases 2 and 3 |
| --- | --- | --- |
| Organize a multi-repository goal | Projects, missions, checks, milestones, blockers, questions and evidence in a shared dashboard | A designated coordinator accepts requests from other chats and reports back to the requester |
| Delegate and review | Coordinator uses native Paseo tools and records assignments manually. Separate reviewer and rework steps | Track attempts, bind workers to missions, route findings back and recover after missed callbacks. Automatic dispatch depends on [per-host tests](research-handoff.md) |
| Wait for a dependency | Record prerequisites and test decisions with fixtures | Recheck actual PR, head, base and merge before releasing dependent work. Track launch and merge decisions separately |
| Restart or replace the coordinator | Reconstruct the plan and next actions from durable records | Reconcile unanswered attempts, persist preferences by scope and resume follow-up. Uncertain delivery can still require a human |
| Get a progress report | Inspect the dashboard and request a manual summary | Linked briefings and bounded checks for stalled work |

For the library and migration example, the MVP can show why migration is blocked and who owns the next step. The [operator path](phase-2.5-results.md) checks public PRs and requires an explicit local worker start. Other routes remain manual. The later target is to resume eligible work after verification. A trusted approval path and reliable worker delivery are prerequisites for unattended actions.

## Comparison with all 12 Matron Coordinator procedures

I classified the primary outcome of each procedure (`matron-bridge-private/coordinator/procedures/`) against the full roadmap. Two are central goals, five have narrower equivalents and five have no planned equivalent. The procedures vary in size. This count cannot estimate a percentage of the product.

| Matron procedure | Coverage | Boundary |
| --- | --- | --- |
| 05 Take in project work | Core | Capture outcomes, checks and dependencies. Use Paseo caller identity |
| 07 Continue project work | Core | Reassess readiness after changes, preserve pending work and avoid duplicate launches |
| 10 Sweep | Partial | Inspect tracked work and decisions. No scan of every session's messages and usage |
| 20 Triage consent | Outside | No delegated handling of Matron room invites, spawn requests or file transfers |
| 30 Unstick a session | Partial | Detect stalled or uncertain assignments and follow up. No automatic provider switching or quota recovery |
| 35 Compact yourself | Outside | Recovery from saved state passed with a scripted agent. Context-threshold compaction is separate |
| 40 Close missions | Partial | Verify completion and retain unresolved checks. No automatic cleanup of abandoned missions and items |
| 50 Refresh statuses | Partial | Record progress and brief the requester. No scheduled rewrite of every project and mission card |
| 55 File projects | Outside | Explicit grouping is planned. No automatic refiling, duplicate merging or tracker cleanup |
| 60 Infrastructure alert | Outside | Surface an unavailable target during dispatch. No general machine monitoring or remediation |
| 70 Unseen | Outside | Open questions can be listed. No cross-device read history or digest of missed messages |
| 80 Merge train or deploy handoff | Partial | Track review, scoped approval and actual merge. No merge queue management, deployment calendar or deployment execution |

## Compatibility with existing Matron installations

[Phase 5](phase-5-implementation.md) adds optional pairing and read-only access to existing projects and missions from a trusted operator terminal. SQLite remains the default. [Phase 5.1](phase-5.1-viewer.md) adds separately approved dashboard reads. Each session creates a write-capable agent device that must be revoked in Matron.

## What's outside the current roadmap

- **Routine library.** None of the 11 Matron routines (`matron-bridge-private/coordinator/routines/`) is scheduled for an exact port. Briefings, status checks and stalled-work follow-up overlap. Daily sweeps, weekly project stories, unseen digests, deploy windows, disk alerts, context thresholds and spare-allowance optimization have no scheduled equivalent.
- **Matron service and apps.** No import or synchronization of existing Matron projects, accounts, histories or approvals. No separate mobile or web client, Matron push delivery, voice, file viewer, transcript archive or full-text Journal search.
- **Collaboration.** No contacts, sharing grants, cross-user rooms, federated Journals, repository visibility grants or agent file-transfer consent.
- **Security and machine management.** No general device administration, signed step-up approval keys, panic lock, account lockdown, protected-box policy, wake-on-LAN or fleet administration. A recorded decision does not confer any of those protections. Keep privileged actions manual until their authorization is verified.
- **Memory and integrations.** The [Coordinator skill](phase-3-results.md) snapshots local preferences by scope at intake. A general memory service, external integration inbox and Matron's verified message citation API are outside scope.

Paseo continues to provide conversations, providers, workspaces, worktrees, agent messaging and runtime permission prompts. The plugin will link these to work records. Native availability can vary by host. The plugin does not promise to reproduce Matron's behavior on those surfaces.

Sources include the Coordinator playbook (`matron-bridge-private/BRIDGE_COORDINATOR.md`), Bridge feature guide (`matron-bridge-private/README.md`), Journal protocol (`matron-journal-private/docs/protocol.md`), [manual trial](manual-trial.md) and [architecture decision](reuse-decision.md). Outside scope means absent from the current plan. It does not rule out future work.
