# paseo-matron roadmap

Phase 5 operator reads · 16 December 2026

**Goal** — Give the user one place in Paseo to delegate work across repositories and machines. The coordinator should know what is running, what needs a decision, and what can start next, even after a conversation is replaced.

**Design** — One Paseo plugin contains Journal and Bridge. A separate [Coordinator skill](../skills/paseo-matron-coordinator/SKILL.md) guides delegation and recovery. One Journal holds the authoritative record across hosts.

Phase 1 passed on a disposable Ubuntu daemon with scripted agents and fixture approvals and PR facts. See the [Ubuntu trial results](phase-1-results.md). The public Phase 1 build already uses [ten upstream Bridge files](upstream-bridge.md).

## Where the investigation stands

The [Phase 5 operator trial](phase-5-verification.md) passed against a disposable public Journal. The [Phase 5.1 dashboard](phase-5.1-viewer.md) passed separate SDK and Chromium trials with scripted approval. Release 1 acceptance and [authenticated standalone acceptance](phase-4-acceptance.md) remain open.

Start with the [manual trial plan](manual-trial.md). Use one Paseo-owned Journal on Ubuntu for the trial. The [independent Phase 2 checks](phase-2-dispatch-results.md) support one opening send over the tested Ubuntu Codex SDK route. The [operator trial](phase-2.5-results.md) used simulated terminal input and scripted model replies. The [Coordinator trial](phase-3-results.md) exercised the manual scenario separately. Keep privileged actions outside the plugin without an isolated operator account. Long-term Ubuntu availability remains untested.

- [Feature coverage](feature-coverage.md) compares the trial and later targets with all 12 Matron Coordinator procedures and identifies omissions.
- [Reuse decision](reuse-decision.md) compares both tested designs. Include selected Bridge modules unchanged and keep the first release independent of a Matron client.
- [Code reuse](code-reuse.md) lists unchanged Bridge exports tested with sample data and the limits of backend reuse.
- [Journal fit](journal-fit.md) explains why existing mission creation needs a writable Matron conversation and which rules to retain.
- [Bridge findings](bridge-findings.md) traces the reservation and approval flow and records the 53 focused Matron test results.
- [Paseo runtime](paseo-runtime.md) compares connected tools with the installed SDK and includes a repeatable receipt test.

## What the user should experience

> Update the library, document the new API, and migrate the app on the MacBook after the library PR merges. Have someone else review the changes. Ask me before merging.

1. The user asks in the Coordinator conversation or forwards the request from another agent. The sender includes the goal, constraints, relevant links and decisions. The coordinator records where to report back.
2. The coordinator creates one project with library, documentation and migration missions. The library and documentation can start immediately. Migration waits for the specified merge.
3. Workers run in appropriate workspaces. The coordinator can take more requests while they work. Each worker reports changes, checks, remaining risks and links.
4. An independent reviewer inspects the changes in the relevant worktree. The coordinator routes findings back to the original worker and tracks unresolved decisions.
5. The user approves a specific merge. The coordinator checks the actual merge before requesting a separate migration launch. A closed, unmerged PR leaves migration blocked.
6. The user gets a short briefing with links to the missions, conversations, PRs and verification evidence. A replacement coordinator can reconstruct the same status from Journal.

## Research findings

Paseo already supports the core delegation loop. Matron adds durable ownership, approval records and rules for continuing work. The main gap is keeping those rules reliable across conversations, worktrees, hosts and restarts.

| Capability | Matron today | Paseo today and proposed use |
| --- | --- | --- |
| Entry point | Dedicated Coordinator with editing tools restricted | Designate a long-lived Paseo agent. A skill describes its role. Verify available permission controls separately. |
| Delegation from another chat | Route work through the Coordinator and tracker | Address the existing coordinator with `send_agent_prompt`. The installed `paseo-handoff` skill starts a fresh agent. |
| Parallel work | Missions assigned to new or existing sessions | Create workers with `create_agent`, reuse agents with `send_agent_prompt`, and isolate edits in worktrees. Select profiles by their notes. |
| Machines | Box discovery, capacity, privacy and wake handling | Discover registered hosts with `list_hosts`. Keep server, workspace and agent IDs together. Test offline behavior before assuming wake or capacity support. |
| Progress | Cross-project missions, milestones, tasks and questions | Paseo Progress supports tickets, `waitsFor`, stages, questions, estimates and deliverables within a worktree. Keep project-wide dependencies in Journal. |
| Results | Journal events, linked conversations and worker outcomes | Agent-scoped callbacks can report completion, errors and permission requests. A finished turn alone does not establish mission success. |
| Continuation | Journal records prerequisites, launch attempts and pending updates | PR subscriptions and callbacks supply signals. Journal must remember what they unblock and prevent duplicate launches. |
| Decisions | Tracker cards and distinct launch and merge approvals | Use Paseo runtime permissions and Progress questions where appropriate. Record the scope and outcome of each project decision separately. |
| Supervision | Scheduled routines, reminders, sweeps and briefings | Heartbeats prompt the same agent. Schedules launch fresh agents. Use callbacks first and occasional reconciliation for missed changes. |
| Recovery | Shared Journal, scoped memories and a coordinator playbook | Store standing rules, bindings, blockers, decisions and pending actions outside chat. Test recovery with a fresh agent. |

### What we verified

- The Ubuntu daemon reported version `0.19.2`. During the initial inspection a registered Mac was online on `0.21.3`. These are observations from this setup, not minimum supported versions.
- The connected tool surface exposed host discovery, agent creation and messaging, activity and status queries, Progress, heartbeats, schedules, permission handling and PR subscriptions.
- The installed tools used `notifyOnFinish`. The public [MCP reference](https://paseo.sh/docs/mcp.md) also describes subscription-based callbacks on newer interfaces. Check the actual daemon contract before choosing an API. External MCP clients may need to query status and activity themselves.
- For a handoff that must survive a busy recipient's current turn, prefer `activeTurnBehavior: "queue"` and check the returned guidance. An unread steer can be lost on interruption. Track acceptance separately from the downstream result.
- The [plugin reference](https://paseo.sh/docs/plugins/reference.md) describes per-daemon installation, host-specific RPCs, client screens and server handlers. The [hooks reference](https://paseo.sh/docs/plugins/hooks.md) describes live lifecycle events. Replaying history does not reproduce every hook. Neither observation establishes reliable remote event delivery.

## Architecture and ownership

| Component | Responsibility |
| --- | --- |
| Paseo | Providers, sessions, streaming, workspaces, worktrees, agent messages, native permissions and remote execution |
| Journal module | Projects, missions, tasks, dependencies, decisions, milestones, scoped rules, pending actions and activity history |
| Bridge module | Associate missions with Paseo agents, record launch attempts, translate events, reconcile missed updates and wake the coordinator |
| Coordinator skill | Break down requests, choose workers, arrange reviews, follow up on blockers, verify evidence and brief the user |
| Plugin UI | Show active missions across projects, work waiting on the user, blockers and links back to Paseo conversations |

One installation keeps the UI, data model and event handling on the same release. Keep Journal independent of Paseo session objects so it can be tested separately. Split the plugins only if another client needs independent deployment or the modules require different trust boundaries.

A Matron project represents a goal that can span several repositories. A Paseo project registers a directory. Link missions to the workspaces they use without requiring a one-to-one mapping.

### Where Journal lives

| Option | Benefit | Cost |
| --- | --- | --- |
| Separate SQLite database on each daemon | Simple local prototype | Splits the history and makes cross-host decisions ambiguous |
| One central Journal on Ubuntu | Shared state with one writer responsible for consistency | Ubuntu must be reachable for new coordination decisions |
| Existing Matron Journal service | Existing ordered event log, replay, deduplication and potential Matron app compatibility | Must validate authentication, conversation identity, API fit and deployment requirements |

Keep standalone SQLite for Paseo-only users. Prioritize a connection to an existing Journal for Matron users. Select one authority per installation and keep its identity and permissions intact. See [connected mode](connected-journal.md).

Keep credentials in the private daemon home. Connected reads return no records during an outage. Standalone can mark a cached view stale while its backend remains selected. Do not copy entire session transcripts into Journal by default.

## Delivery plan

Follow the [implementation workflow](implementation-workflow.md) for build order, independent tasks and acceptance checks.

### 1. Journal and a manual delegation trial

- [x] Check existing Matron APIs for Paseo-only missions. Creation requires a Matron conversation.
- [x] Verify Ubuntu during the trial, built-in SQLite outside the install directory, rollback and persistence across reload.
- [x] Record goals, mission acceptance criteria, tasks, prerequisites, blockers, decisions, milestones and evidence. Keep an ordered activity history and stable IDs.
- [x] Provide a cross-project screen with active work, ready work and questions. Expose `project_create`, `project_list`, `mission_create`, `mission_get`, `mission_list` and `mission_update` as agent tools.
- [x] Use a short coordinator prompt and native Paseo tools to run the example workflow manually. Record where work requires manual bookkeeping or follow-up.

**Exit check passed in the fixture.** After the former coordinator lost write access and its conversation was archived, a replacement recovered the requester, owners, reviewer, evidence, missing permissions and next actions from Journal. Approval alone kept migration blocked. Matching fixture decisions and a verified merge made one migration eligible. No Mac worker started.

[Steps 1A–1E](phase-1-results.md) passed with 24 regression tests, typecheck, actual plugin reload, agent-scoped tool calls and Chromium dashboard checks. The user decisions, review content, PR outcome and Mac destination were simulated. Keep dispatch manual.

### 2. Bridge and reliable continuation

[Public Bridge checks](upstream-bridge.md#phase-2-checks-before-dispatch) passed at `08efbbd4b9a886f4442f4cdd137aecbde42deec3`. Two refreshes made no changes. Typecheck, 27 tests and live coordinator tool replay across reload passed. Intake now rejects repeated dependency edges.

- [x] Replace the 18 private Bridge files with [ten pinned public files](upstream-bridge.md) for the Phase 1 publication.
- [x] Add a repeatable upstream refresh script and check for changed imports.
- [x] Verify equivalent validation and tool responses, run the full suite and confirm plugin load, reload and persistence without access to the private fork. Record results before implementing automatic dispatch.
- [x] Verify Ubuntu creation, delivery, events, failures, disconnect and reload. The [independent test](phase-2-dispatch-results.md) covered real Codex transport. The [integrated test](phase-2-results.md) used a scripted provider.
- [ ] Repeat on an authorized disposable MacBook route. No such destination was available.
- [x] Bind each attempt to its mission, host, workspace and agent. Record intent before dispatch and reconcile uncertain replies before retrying.
- [x] Separate launch and merge decisions. Recheck repository, PR, head, base and merge outcome with a read-only GitHub request. A live read verified a merged public PR and rejected a mismatched head.
- [x] Add an operator-only terminal for scoped decisions and explicit dispatch. The dashboard and six coordinator tools cannot grant consent.
- [x] Connect checkout and workspace PR hints to fresh GitHub reads. Provide an explicit recheck for missing notifications.
- [ ] Verify a real human operating an isolated account, an authenticated model turn through the installed dispatcher and delivery of a live matching PR change.
- [x] Persist pending changes until the coordinator acknowledges the version it inspected. Recheck after reconnect and retain work that is waiting for capacity.
- [ ] Add remote plugin installations only where local hooks or tools are necessary.

**Exit check passed in isolation.** Duplicate recovery after losing both replies produced one bound worker and one opening task. Revocation kept an idle worker at zero starts. Denial, worker failure, a changed PR or unmerged closure blocked progress. See [Phase 2 evidence and limitations](phase-2-results.md). Production automation remains off.

#### Phase 2.5 integration

[Ubuntu integration results](phase-2.5-results.md) cover terminal decisions, single-use dispatch grants, three Codex workers with scripted model responses, lost replies, restart, reload and a Chromium dashboard check. Live GitHub reads matched a merged public PR and rejected a different head. The event payloads and terminal input were simulated. Only an explicit operator action can start work. Unattended launch is disabled. Mac dispatch and all merges remain manual.

### 3. Reusable Coordinator skill

- [x] Package intake, delegation, independent review, rework, recovery and a linked briefing in the [Coordinator skill](../skills/paseo-matron-coordinator/SKILL.md).
- [x] Document [operator-supplied discovery](../skills/paseo-matron-coordinator/references/manual.md#find-the-coordinator), verified return addresses and explicit ownership transfer. A replacement recovered the project mid-review in the manual fixture.
- [x] Snapshot local Journal and source-workspace preferences at intake. There is no shared preference service.
- [x] Check callback-driven follow-up in isolation. No stall required a heartbeat. Reconcile outstanding callbacks manually on transfer.
- [ ] Verify remote sender identity, return routing and callback delivery across a handoff.
- [ ] Run the full authenticated scenario from one request through independent review, replacement, operator decisions, verified merge, migration and a single return briefing.

**Manual scenario passed separately.** The [Phase 3 results](phase-3-results.md) distinguish the scripted Journal scenario from local Paseo messaging. Managed dispatch owns its reservation and opening task. Reviewers and unqualified routes use authorized manual delegation. A decision alone never launches work. The end-to-end exit check remains open.

### 4. Standalone acceptance

Track the full authenticated run separately in [Phase 4 acceptance](phase-4-acceptance.md). A successful standalone run does not demonstrate connected mode.

### 5. Existing Matron Journal

See the [Phase 5 implementation workflow](phase-5-workflow.md) for parallel assignments, release order and acceptance checks.

The [product review](phase-5-product-review.md) and [implementation plan](connected-journal.md) prioritize switching between apps without duplicating projects. The public server is the first compatibility target.

- [x] Prove [pairing, shared mission updates and revocation](connected-journal-probe.md) against an isolated public Journal.
- [x] Verify the endpoint, paired device and account in a private operator terminal. Test revocation, delayed responses, private records and switching back to unchanged standalone work.
- [x] Read an existing project and pending question as the operator. A native fixture answer cleared the question on refresh with stable mission IDs, no launches and no coordinator change. See [Release 1 evidence](phase-5-implementation.md).
- [x] Verify individual Matron approvals, signed requests, viewer isolation, native answer refresh and revocation in [Phase 5.1](phase-5.1-viewer.md).
- [x] Add [host-wide switching in Paseo](phase-5.1-viewer.md#switch-journals-in-paseo) with account review and confirmation. Preserve the local Journal.
- [x] Review [client storage](phase-5.2-client-storage.md) and [pairing](phase-5.2-pairing.md). One approval worked in a probe. Browser storage failed isolation.
- [x] Define the [signed setup and first-session contract](phase-5.2-contract.md) and verify the offline signing tests.
- [x] Verify [single approval and isolation](phase-5.2-verification.md) for the first in-memory session in disposable Paseo Web and SDK trials.
- [x] Review Phase 5.2 and check clock differences during setup, first access and separate approval.
- [x] The user confirmed [fresh MacBook setup and dashboard access](phase-5.3.2-verification.md#macbook-acceptance-remains-open) with one approval. This covers the initial read only. See the [original handoff](phase-5.2-workflow.md#next-handoff).
- [ ] Defer persistent authorization until isolated signing and independent revocation are proven on each supported client.
- [x] Verify the [read-only workspace command and private session shortcuts](usage.md#remember-a-destination-for-this-session) on Ubuntu Web. [Phase 5.3.3](phase-5.3.3-verification.md) confirmed one Open per worktree, isolation, archive and restore, scripted changes and zero observed plugin tracker writes.
- [ ] Complete [cross-device acceptance](phase-5.3.3-verification.md#acceptance-results) against the same disposable plugin host and Journal account. Native Mac testing is deferred. Overall result remains **PARTIAL**.
- [ ] Repeat the [native question, interruption and recovery scenario](phase-5.3.3-verification.md#native-follow-up) with human approval in the installed dashboard and native app. Verify device cleanup. Review publication separately.
- [ ] Contribute one attributed milestone to an existing mission. Verify retries, interruption and ownership changes cannot duplicate it.
- [ ] Close Paseo and continue in Matron. Reconnect and verify the same records. Reassess deeper automation only after that trial.

## Source material

### Matron in the adjacent checkouts

- Coordinator instructions (`matron-bridge-private/BRIDGE_COORDINATOR.md`), project intake (`matron-bridge-private/coordinator/procedures/05-take-in-project-work.md`) and continuation (`matron-bridge-private/coordinator/procedures/07-continue-project-work.md`)
- Session recovery (`matron-bridge-private/coordinator/procedures/30-unstick-a-session.md`), scheduled routines (`matron-bridge-private/coordinator/routines/`) and Bridge overview (`matron-bridge-private/README.md`)
- Journal design (`matron-journal-private/README.md`) and protocol (`matron-journal-private/docs/protocol.md`)

### Paseo

- [Orchestration](https://paseo.sh/docs/orchestration.md), [example workflows](https://paseo.sh/docs/orchestration-workflows.md), [profiles](https://paseo.sh/docs/agent-profiles.md) and [skills](https://paseo.sh/docs/skills.md)
- [Schedules and heartbeats](https://paseo.sh/docs/schedules.md), [plugin quickstart](https://paseo.sh/docs/plugins.md), [plugin reference](https://paseo.sh/docs/plugins/reference.md) and [hooks](https://paseo.sh/docs/plugins/hooks.md)
- Local skill references under `~/.agents/skills/` include `paseo`, `paseo-help`, `paseo-handoff`, `paseo-progress` and `paseo-plugin`. Recheck these against the installed versions before implementation.
