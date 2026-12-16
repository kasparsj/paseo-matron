# Phase 5 proposal — use an existing Matron Journal

**Target experience.** Start a project in Matron, inspect it in Paseo, contribute a result and close Paseo. The same project, mission, milestone and coordinator must still be usable in Matron. The reverse path should work without requiring an active Paseo installation for ordinary Matron work. The [implemented subset](phase-5-implementation.md) pairs a device and reads existing records through a private operator terminal. SQLite remains the default. The [dashboard trial](phase-5.1-viewer.md) requires independent Matron approval for each session. Contributions and two-way use remain proposals.

## Decision

Keep standalone mode for new and existing Paseo-only users. Offer connected mode to operators with an existing Journal. In connected mode Journal owns the shared records. Treat Paseo as an additional participant. Start with shared reads, then enable explicit contributions to existing missions. Do not start by copying databases or replacing the user's Matron coordinator.

| Concern | Standalone | Connected |
| --- | --- | --- |
| Source of truth | Existing SQLite per configured authority | One selected Journal endpoint and account. Use its IDs, visibility and events |
| What survives closing Paseo | Local records remain on the daemon | Matron clients can read committed progress and continue via their own Bridge. Paseo workers and their runtime history remain in Paseo |
| Ownership | Local binding and operator CLI | Existing Matron coordinator stays in charge. A Paseo binding conveys no Matron rights |
| Approvals | Existing scoped local decisions | Native Matron path for shared actions. No translation of a local approval into a Matron grant or the reverse |
| Service unavailable | Existing local behavior | Show connection failure. Block writes and launches. Never fall back to a second writable Journal |

**Switching modes** is an explicit operator action. Show endpoint, account, active mode and outstanding attempts before switching. Resolve uncertain sends first. Stop subscriptions and invalidate old sessions and action grants. Preserve the local database intact. Returning to standalone reopens that database. No bulk import, delete or automatic merge of existing projects. Scope local mappings and retry records by endpoint, account, device and backend generation. Do not treat display numbers as global IDs.

## What public upstream actually supports

The [public Journal probe](connected-journal-probe.md) ran on [MatronHQ Journal e407d2d](https://github.com/Matronhq/matron-journal/tree/e407d2d0f0d8b77823520d0ef4d4fa6c7e6200e3). It used disposable accounts and real HTTP and WebSocket requests. A newly paired agent read a pre-existing project, joined an existing mission, posted one milestone despite a retry, left and lost access on revocation. The original Matron agent kept working. No change to Journal was needed for that scenario.

| Capability | Public revision | Implication |
| --- | --- | --- |
| Device enrollment | [Agent pairing](https://github.com/Matronhq/matron-journal/blob/e407d2d0f0d8b77823520d0ef4d4fa6c7e6200e3/docs/protocol.md#agent-pairing-device-authorization) via a user-approved code | Pair a dedicated agent device. Keep its credentials on the server. An agent token can write even when the initial UI only reads |
| Existing work | [Project routes](https://github.com/Matronhq/matron-journal/blob/e407d2d0f0d8b77823520d0ef4d4fa6c7e6200e3/src/projects-http.js) and [mission routes](https://github.com/Matronhq/matron-journal/blob/e407d2d0f0d8b77823520d0ef4d4fa6c7e6200e3/src/missions-http.js) provide lists, details, items, milestones and conversation associations | Display only fields actually returned. Omit unsupported readiness and gate indicators |
| Write attribution | Mission creation and joining require a writable conversation. Project creation alone can omit one | Map a real participating Paseo agent to its own Journal conversation. No impersonation or arbitrary foreign conversation IDs |
| Managed workflows | The inspected public routes lack the fork's atomic project intake, continuation and managed attachment endpoints | Do not call a series of writes atomic or infer dispatch rights from an ordinary join. Leave managed intake and automated launches unavailable in the first connected release |
| Fork-only behavior | The [earlier experiment](journal-adapter-probe.md) tested verified intake and dependency checks on two other revisions | Keep as a separate compatibility target. Verify capabilities and trusted client origin before exposing any additional operation |

## Implementation order

See the [Phase 5 implementation workflow](phase-5-workflow.md) for parallel assignments, release order and acceptance checks.

1. **Connection and privacy.** Start from [server initialization](../index.server.ts) and the [dashboard RPC](../shared/dashboard.ts). Select the backend before opening a database or attaching hooks. Keep standalone unchanged. Pair through the Journal device flow. Verify the endpoint and account before showing data. The current dashboard RPC lacks a verified per-viewer Matron identity. Start with an operator-only read probe in a dedicated, single-user environment. Do not expose an account-wide response to every attached Paseo client. Require explicit viewer authorization or keep the dashboard unavailable. Test expired pairing, revocation, private projects, different accounts, shared hosts and log redaction.
2. **Read an existing project.** Implement only a small remote read interface for project list/detail and mission detail. Use a separate connected display model so the [local schema](../shared/model.ts) cannot manufacture missing checks or approvals. Prove native edits appear on refresh. Re-fetch after reconnect, handle merged IDs and clear inaccessible data on authorization loss. Keep the local SQL operator, PR watcher, binding and dispatcher disconnected from remote records.
3. **Contribute one result.** With explicit participation, persist the mapping from Paseo server, workspace and agent to the Journal conversation. Register via `convo_upsert`, join the selected mission, post a progress milestone and leave when done. Show what data will leave Paseo. Send only an approved summary and appropriate links. Never mirror full transcripts by default. Persist intent and a stable operation key before writes. Reconcile lost replies by reading the same mission. A new coordinator or paired device cannot safely replay an old device's key without checking the remote outcome.
4. **Validate independence.** Use a disposable running public Journal, native Matron client and Bridge, plus the installed plugin. Start in Matron. Repeat from a Paseo-originated contribution. Verify native and Paseo views agree on IDs, role, count and content. Stop Paseo, then update and close the work in Matron. Reconnect Paseo and verify the same result. Repeat with a lost reply, owner transfer, network outage and revoked device. Require zero duplicate projects, milestones or workers, unchanged coordinator and no unauthorized reads. Run `npm run typecheck` and `npm test` for standalone regressions.
5. **Decide on deeper integration from evidence.** Only after that trial, evaluate new shared project creation, decision cards, discovery, preferences and managed delegation. Check whether a standard Matron client can actually address a Paseo participant and what happens to messages while offline. A metadata registration alone does not implement a Bridge. Require a supported inbound delivery path before presenting an interactive conversation. Keep shared dependencies native or explicitly unavailable. Avoid rebuilding Matron routines inside Paseo.

The [product review](phase-5-product-review.md) tracks feature priorities. The separate Phase 4 acceptance trial remains evidence about standalone operation. It cannot establish connected compatibility.
