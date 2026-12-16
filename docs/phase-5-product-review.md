# Phase 5 product review

16 December 2026 · Paseo Matron `6da7616024b1e8e8cb4974b3a8eac0851f5f491c`

**Make an existing Matron Journal usable from Paseo.** A Matron user should open the same project in either app, see who needs to act and follow the work without re-entering the plan. A Paseo-only user should keep the current local SQLite workflow without a Matron account. The pinned build supports only standalone operation. This review predates the [operator-only implementation](phase-5-implementation.md). The connected dashboard and two-way use remain proposals.

**Start with a read-only view of existing projects and missions on public Journal.** Let the user follow a pending question into native Matron, answer it there and see the updated state on refresh in Paseo. That proves a useful switch between apps without creating a second project, moving the Coordinator or granting permission to run anything. A later update from Paseo should let a worker report a result on that same mission once attribution and conflict handling are verified.

## Phase 5 proposal

### Choosing where work lives

Offer one explicit choice per Paseo daemon installation. Opening another app should require no backend change. Changing the backend selects a different collection of records.

| Choice | Setup and everyday behavior |
| --- | --- |
| **Paseo only** | Keep existing installations on SQLite automatically. No Journal endpoint, account or network check required. Show the local source and bound Paseo Coordinator. Keep the six local tools, operator workflow, preferences and recovery history. |
| **Connect to Matron Journal** | The operator selects the existing service and pairs a dedicated agent device outside chat. Before switching, show the verified account, Journal label and available capabilities. Start with **View only**. Show the source, last successful refresh and where to act on every detail view. Provide **Open in Matron** only for verified destinations. Otherwise show the native record number and navigation instructions. |

Keep each project's identity scoped to the service, account, record type and stable ID. A title or number can match unrelated local work. In connected mode the running Journal owns shared records. Read them through supported service interfaces. Never open its database directly, copy work into a second editable store or treat a connection as an import.

- **Switch deliberately.** Show outstanding local attempts and unresolved sends before leaving standalone. Resolve uncertain sends first. Reconcile or hand off remaining work before changing modes. Switching does not cancel workers. Invalidate old views and tool sessions, isolate late results and prevent the local CLI from acting on a connected number. Switching back restores the original SQLite records without copying approvals or replaying requests.
- **Handle outages visibly.** Distinguish an empty result from unavailable service or rejected access. During a transient outage, label any retained same-account view stale and disable actions. On revocation, explicit sign-out or account change, clear the former view and ignore late responses. Never silently fall back to SQLite or queue a write for another backend.
- **Keep access narrow.** Keep credentials out of prompts, dashboard payloads and logs. Verify that everyone able to open the view is entitled to that Journal data. At the pinned build the [dashboard handler](../index.server.ts) reads the installation's Journal and the [client cache](../client/dashboard.tsx) uses the Paseo host alone. Neither establishes Matron account isolation. If viewer access cannot be established, keep connected records out of the dashboard.

### What belongs in each app

| Owner | Responsibility in connected mode |
| --- | --- |
| Matron Journal and native Matron | Own project and mission identity, visibility, item answers, history and native conversation links. Keep role changes, consent, signing, protected-machine rules, memory administration, routines and briefing publication in Matron. If a Coordinator is configured, it remains responsible for native supervision. |
| Paseo | Own workspaces, worktrees, providers, conversations, local runtime permission prompts, messages and callbacks. A Paseo agent is not a Matron conversation. Opening a mission does not join it, take the Coordinator role or launch a worker. |
| Paseo Matron | Display permitted tracker facts, their source and freshness. Guide the user back to the right app for each action. Later, associate explicitly selected Paseo work with one mission and return an attributed result through a supported write. Keep runtime delivery evidence separate from shared mission status. |

The initial scope is the user's own visible tracker records. Cross-user and federated work, transcript synchronization, switching a running agent between apps and migration of standalone histories are separate problems. A short status update must never imply that review passed, a merge occurred or a mission closed.

### What each Journal revision can support

I reviewed source and the separate [public Journal experiment](connected-journal-probe.md). It reports that a scripted, paired agent read existing work, joined a mission, posted one milestone despite a same-device retry and left. The original agent continued, the Coordinator stayed selected and revocation stopped the paired agent's reads. This is protocol evidence. It did not test an installed plugin, native app switching, real human pairing or retries across devices. I ran no API experiments and accessed no live Journal.

| Source | Product implication |
| --- | --- |
| **Public Journal `e407d2d0`** | `src/projects-http.js` and `src/projects.js` provide project lists, detail, missions, items awaiting the user, recent milestones and feeds. Reads can follow a merged project to the survivor. `src/missions-http.js` and `src/missions.js` expose mission detail, open items, milestones and linked conversations. Display native open or closed state and status text. Do not invent local Ready, review, PR or launch state to satisfy the [standalone schema](../shared/model.ts). |
| **Public access and writes** | `src/http.js` and `src/integration-http.js` restrict integration credentials to a separate allowlist without tracker reads. A credential may allow more than the screen exposes. Verify its scope separately. Prefer an attributed milestone to replacing a shared status that someone else may have edited. Mission creation still needs a writable Matron conversation even with `attach: false`. Project creation alone cannot deliver a whole plan. `src/http-who.js` scopes retry keys to the device. `src/briefings-http.js` reserves latest-briefing reads for clients. |
| **Other Journal variants** | The [earlier disposable probe](journal-adapter-probe.md) examined managed intake and dependency checks. It did not establish a Paseo identity or public managed intake. Treat extra fields as optional and keep approval and claim handling native. |

Use the public tracker as the baseline. Enable richer views only with affirmative capability and access evidence. An absent, forbidden or unrecognized field must never be interpreted as a satisfied dependency. No private checkout should be required for the public path.

### Ranked interoperability scenarios

These estimates assume one operator alternating between apps across several projects. Frequency reflects expected use. Risk describes the cost of getting it wrong. Effort includes verification. Access and identity must be resolved before exposing any records.

| Rank and scenario | Impact and frequency | Risk | Effort and dependency |
| --- | --- | --- | --- |
| 1. Open a Matron project in Paseo, resolve a question in Matron and refresh | High, every working session | High. Wrong account or misleading state | Medium. Authorized reads, account isolation, native IDs and clear navigation |
| 2. Recover after a disconnect, native edit, project merge or backend switch | High, every return to work | High. Data leakage, hidden changes or acting on the wrong mission | Medium. Ship with rank 1. Requires fresh reads, scoped caches and separation from local tools and actions |
| 3. Contribute one milestone from Paseo and continue in Matron with Paseo closed | High, each handoff | High. Duplicate reports or overwriting a native edit | Medium to large. Requires supported attribution, explicit destination, conflict protection and recovery after a lost reply |
| 4. Start a request in Paseo and continue it under the native Coordinator | High, each new cross-app goal | High. Duplicate plans, impersonation or competing workers | Large. Requires verified origin, one accountable Coordinator, a stable request identity across devices and a supported intake route. Use native intake until proved |
| 5. Show richer managed gates on compatible forks | High for dependent work, limited to supported installations | High. Incorrect readiness could prompt an unsafe launch | Medium for display. Requires capability checks and separate fixtures for continuation with and without grants. Defer execution |

### What changes in the previous priorities

| Earlier proposal | Connected mode | Standalone mode |
| --- | --- | --- |
| Coordinator discovery | Reuse the visible Matron role where permitted. Do not elect another Coordinator. A Matron conversation lookup still cannot supply a Paseo messaging address. | A current local binding lookup would still help new chats and handoffs. |
| Intake deduplication | Viewing existing IDs removes the need to recreate projects. Future writes still need replay protection across apps. Ordinary device keys and the fork's verified message sequence have different scopes. | The reproduced duplicate remains a real issue. Keep the [local regression plan](#deferred-standalone-intake-checks) for that backend. |
| Preferences | Avoid a second shared memory editor. Keep Matron preferences native and Paseo execution settings local. Do not infer repository or machine scope from a workspace name. | Preview applicable defaults and preserve the original snapshot on replay. |
| Approval experience | Show the native decision and where to answer, if visible. Avoid duplicate prompts. Never translate a local terminal grant or runtime permission into Matron consent. | Separate actionable, denied, revoked and uncertain cases. Retain merge time to distinguish prior approval from later consent. |
| Plan changes | Show native changes on refresh. Use the fork's native PR rebinding and fresh approval where available. Public tracker edits cannot substitute for managed gates. | Changing a pinned PR still needs safe replanning, history and invalidation of affected decisions and evidence. |
| Recurring supervision | Reuse enabled Matron routines. Avoid a second sweep, reminder or briefing publisher. Paseo callback recovery remains local unless handoff is explicitly supported. | Consider one bounded reminder per unresolved change, stopping on resolution or transfer. |

### Smallest next slice and acceptance criteria

Start with an operator-only read in a dedicated environment. Expose a **read-only public Journal dashboard with a reversible backend choice** only after viewer isolation passes. This covers ranks 1 and 2 in the [connected mode plan](connected-journal.md). In connected mode, keep the standalone tools, operator commands and PR watcher off the connected records. Do not fabricate a local binding to make them work. Leave creation, status writes, role changes, dispatch, migration and automatic synchronization out of this slice. These are future acceptance checks.

1. **Standalone continuity.** Upgrade an existing SQLite fixture with no connection configured. Verify identical IDs, decisions, pending attempts, history and binding, with zero Matron requests. A fresh Paseo-only setup also works without credentials.
2. **Switch apps.** In an authorized disposable public Journal, create a project with two missions, a milestone and an open question through Matron. Compare IDs, status, visible links, milestone and question in Paseo. Resolve the question in Matron. One successful refresh removes it from the waiting list and preserves both mission IDs. Opening and refreshing cause zero tracker mutations, dispatches or duplicate notifications.
3. **Respect access.** Test two accounts with matching display numbers, a hidden record, an unsupported credential and revoked access. No inaccessible content, counts, links or credentials reach the screen, agent tools or logs. A delayed response from the previous account cannot repopulate the view.
4. **Recover and switch back.** Disconnect during refresh, reconnect after a native edit and follow a merged project to the surviving ID. Confirm stale and denied states differ from empty results. Switch back to SQLite with a colliding mission number. Neither backend changes the other's records. A stale tool session, outstanding grant or late callback cannot act against the newly selected backend.
5. **Keep upstream usable.** Run the public case without fork modules. No managed actions or fabricated statuses appear. Repeat with continuation-only and grant-capable fixtures. Missing or denied optional data leaves ordinary authorized reads usable and confers no authority.

**Gate for two-way use.** Before enabling rank 3, preview the exact summary, links and destination. Associate a real Paseo participant with its own Journal conversation, join the selected mission, contribute one milestone and leave. Close Paseo. Verify that native Matron can continue and close the mission. On reconnect, require the same IDs, one attributed milestone, the native edits, an unchanged Coordinator and zero new workers. Registration alone does not establish a working chat route.

Repeat with a lost reply, replacement device, ownership transfer, closed mission and revoked access. Reconcile against the original mission before retrying. Preserve concurrent native edits. If attribution or delivery is uncertain, stop for inspection. Full cross-app intake additionally requires one verified request, one plan and one responsible Coordinator after replay or handoff.

## Source comparison and standalone evidence

I read committed trees with `git rev-parse`, `git ls-tree -r`, `git show <revision>:<path>` and `git diff`. The identifiers below refer to local Git objects. They establish source behavior only. I did not infer deployed versions, enabled routines or current remote branch tips from checkout names. Paths in the Matron comparison are relative to the named repository.

| Baseline | What the source establishes |
| --- | --- |
| Public MatronHQ Bridge `08efbbd4b9a886f4442f4cdd137aecbde42deec3` and Journal `e407d2d0f0d8b77823520d0ef4d4fa6c7e6200e3` | Both were the local `upstream/master` refs in the upstream-tracking clones. Bridge has 10 procedures and 11 routine files. Journal supplies role lookup, tracker, memory, routines and briefings. Journal's `src/projects-http.js` lacks managed intake, continuation and project launch grants. |
| Other variants | The [coverage inventory](feature-coverage.md) includes procedures 05 and 07 and additional behavior in 60 and 80. The [historical grant tests](bridge-findings.md) concern a separate variant. These capabilities cannot be assumed on public Journal. |
| Paseo Matron on `main` | I compared each of the ten [bundled files](../server/bridge/README.md) with `git show 08efbbd:lib/<file>` in Bridge using `cmp`. All matched. [The adapter](../server/tools.ts) selects operations from those handlers. Multi-mission intake, decisions and continuation state belong to Paseo Matron. The plugin runs independently of both services and imports no Matron history or approvals. |

### Which Matron behavior matters

- **Role and memory.** Public Journal `src/coordinator-http.js` lets clients choose the role and filters lookup results by visibility. With an active approval key, role changes require a signature. The plugin has no equivalent signed approval or protected-machine policy. Bridge `lib/coordinator.js` refreshes the role, assembles `BRIDGE_COORDINATOR.md` and the playbook, and restricts editing tools on supported launch paths. Journal `src/memories.js` covers global, Coordinator, repository and machine scopes. Ordinary mission creation checks a writable Matron conversation in `src/missions-http.js`. A Paseo agent ID alone cannot supply that origin.
- **Managed work.** A verified request, permission to start a worker and evidence that the worker joined a mission are separate checks. A notification grants no authority. The public reader makes none of these decisions.
- **Merge evidence.** The standalone plugin checks GitHub directly. Its evidence cannot substitute for an upstream approval tied to a particular owner, revision and merge time.

## Everyday use in standalone mode at the pinned build

The current build supports supervised work on one local Journal. A replacement can recover owners, failed checks and blockers. The operator distributes the route, reviews decisions and intervenes when delivery or completion is uncertain. Keep privileged actions outside the plugin wherever agents share the operator’s account. A full authenticated workflow remains unverified.

For the [library, documentation and migration request](ROADMAP.md#what-the-user-should-experience), the documentation can finish while the library is in review. I expect the most friction in getting the request to the current owner, handling a changed PR after rework and recovering a missing result.

| Step | What works | What someone still has to do |
| --- | --- | --- |
| Set up | A single plugin installation supplies a [local SQLite Journal](../server/database.ts) and Matron sidebar. [Binding](../server/bind.ts) advances one ownership revision for all projects. [Open and call checks](../index.server.ts) restrict the six tools to the bound foreground interactive agent on the matching daemon. | The operator [selects one home](../README.md#select-the-coordinator), binds exact IDs and opens or reopens the agent. Supply the [skill](../skills/paseo-matron-coordinator/SKILL.md) separately, as it is outside the [package file list](../package.json). The plugin appends tools without disabling native editing. Separate installs have separate histories. |
| Find and forward | [Native Paseo](paseo-runtime.md) supplies host, workspace and agent lookup, queued prompts, status and activity. The [helper](../skills/paseo-matron-coordinator/scripts/prepare.mjs) checks the supplied destination against host and session data. | The operator distributes and refreshes the address and revision. An unbound chat has no authoritative lookup. The dashboard shows the Coordinator only alongside existing projects. Verify sender provenance and return to the same conversation. A running former owner can still receive ordinary messages. Stop on unclear identity or silence. |
| Plan and remember | [Six tools](../server/tools.ts) expose `project_create`, `project_list` including detail and ordered history, `mission_create`, `mission_get`, `mission_list` and `mission_update`. [Journal](../server/journal.ts) saves up to 24 initial missions atomically. [Rules](../server/rules.ts) validate dependencies and reject cycles. | Read every project page. The helper matches a UUID and request digest in instructions. It copies operator-maintained Journal and exact **source** workspace defaults into new projects. The [guide](../skills/paseo-matron-coordinator/references/manual.md) gives explicit requests priority. The helper appends text, leaving conflicts to the Coordinator. There is no shared preference editor, target-repository lookup or retroactive update. |
| Assign and review | Paseo supplies agents, worktrees, messaging, callbacks and runtime permission prompts. The plugin tracks reservation, binding, receipt, report and named checks separately. A required review rejects the author's agent ID and requires the reviewer's report for checks. A failed check needs rework before it can pass. | For authorized manual work, reserve before contact, bind, queue once and verify receipt. Arrange a separate reviewer in the same worktree. Return findings to the author and repeat review. Reusing the same people and inspecting the exact revision are skill instructions. Journal checks agent IDs and requires evidence fields. The Coordinator must verify their contents. |
| Decide and start | The [read-only dashboard](../client/dashboard.tsx) shows role decisions, scope, blockers, evidence, conversation links and the last managed attempt. It refreshes every 15 seconds and marks stale data. [Operator commands](../server/operator.ts) support review, approve, deny, revoke, recheck, dispatch, recover and resume. | Review the mission number, ID, revisions and scope on the correct host. Launch approval covers role, host, workspace, runtime and task for one plan revision. Worker, reviewer and merge decisions are separate. Decisions and potential sends require typed confirmation. Dispatch, resume and recovery use a [single-use grant](../server/actions.ts) tied to the reviewed snapshot. Only explicit dispatch or eligible resume can advance a managed worker. This route requires local Ubuntu, Paseo 0.19.2, the default plugin and `codex/gpt-6-luna` in `auto`. Reviewer and remote assignments remain manual. |
| Wait for a merge | A `task_done` edge checks one named result. A `pr_merged` edge requires all parent checks, matching approval and a verified merge commit for the pinned repository, number, head and base. [PR hints](../server/notifications.ts) can trigger [anonymous GitHub reads](../server/pull-request.ts) after approval. | The operator rechecks after missed signals. Closed without merge, a changed head or an unknown result keeps the gate shut. Managed dispatch rechecks PR prerequisites before creation and send. Migration still needs its own launch decision. Merging stays external. For a late PR, add a verification mission and then the dependent mission. The [update schema](../shared/model.ts) cannot change an existing PR, task, route or edge. Escalate a changed pin. |
| Recover and transfer | [Dispatch](../server/dispatch.ts) saves intent before each external write. Recovery inspects the expected worker. Resume after send intent can only inspect. [Local inspection](../server/local.ts) needs one complete timeline page of up to 100 entries with one matching user message and turn. The turn hook supplies the outcome. | A missed hook can leave delivery confirmed and completion unknown. A failed or canceled managed turn cannot be cleared with a manual report. Inspect with the operator and hold ambiguous sends. Pause outbound work, rebind, refresh routing and read history. Reconcile callbacks still addressed to the old chat. Acknowledging an older generation leaves newer work pending. |
| Brief the requester | The skill records intent in activity via the first mission, then uses Paseo to return one linked summary with evidence, remaining decisions and next owner. | Verify the destination again. Reconcile earlier intent before any retry. An empty project needs manual handling. Journal and messaging commit separately. There is no guaranteed final receipt, automatic callback transfer or latest-briefing card. |

## Where the coverage claims need qualification

[Feature coverage](feature-coverage.md) describes the original standalone roadmap. Its two core procedures have usable pieces today. Both still require active supervision. The five partial and five outside classifications are reasonable as scope labels. The table uses the file numbers in Bridge `coordinator/procedures/`.

| Procedure | Result in Paseo Matron |
| --- | --- |
| 05 Intake, fork | Atomic initial plan plus skill-based replay. No verified source-message key in Journal or atomic multi-outcome intake into an existing goal. |
| 07 Continue, fork | Persisted attempts, gates and acknowledgements. No pending-project wake loop, proposal batch or automatic restart. The local adapter checks workspace availability. It has no model quota signal. |
| 10 Sweep | Dashboard and tools cover tracked missions. No all-session transcript, usage, machine and unread sweep. |
| 20 Consent | No delegated decisions for rooms, spawns or transfers. Runtime permissions and local project decisions have different purposes. |
| 30 Unstick | Inspect one saved attempt and possibly resume before send. No automatic quota recovery, provider switch or general session repair. |
| 35 Compact | Handoff rebuilds state. No context threshold or Coordinator self-compaction. |
| 40 Close | Done is computed from checks, tasks, milestones and current blockers. No separate close operation, abandoned-item cleanup or requirement to clear every question. |
| 50 Refresh | Current status and manual next steps appear on cards. No recurring rewrite of project and mission summaries. |
| 55 File | Explicit grouping and follow-ups only. No merging of similar goals, refiling or project closure. |
| 60 Infrastructure | Unavailable workspaces can block a start. No infrastructure alert handler. The fork also distinguishes continuation wakes from alerts. |
| 70 Unseen | Questions and decisions appear in filters. There is no per-user read state, digest or suppression of previously raised items. |
| 80 Merge or deploy | Public guidance delegates ready work. The fork adds exact PR and owner binding. The plugin checks public merge evidence. It has no merge-owner workflow, train or deploy window. |

**Journal lists nine starter routines.** I checked Bridge `coordinator/routines/` against public Journal `src/routines.js`, `src/routines-sweep.js`, `src/routines-triggers.js`, `src/briefings.js` and `src/week-stories.js`.

- The starter set lists five schedules. `daily-sweep`, `project-status` and `session-health` overlap with manual inspection. `unseen-digest` and `deploy-window` have no equivalent.
- Four starters respond to conditions. `context-over`, `stalled-session`, `disk-low` and `spare-allowance` have no corresponding monitor here. An uncertain assignment is different from a session hitting a usage limit.
- `briefing` runs on request in Matron and stores a briefing with its chat message. `weekly-stories` describes a daily timeline update in the playbook. Journal supports the entries, but that name is absent from the starter set. I did not verify any deployment's schedule.

Paseo has [native heartbeats and schedules](ROADMAP.md#research-findings). A heartbeat can prompt an existing agent and a schedule can start a fresh one. Neither automatically establishes the Journal binding. This plugin installs no such routine. Dashboard refresh, PR reads and turn hooks do not supervise the project.

## Evidence and limits

**Standalone checks at the pin.** On Node 22.22.0, `npm run typecheck` passed and `npm test` passed 67 of 67 with zero skipped. Relevant tests cover [tool exposure](../tests/tools.test.mjs), [transaction rollback and replay](../tests/journal.test.mjs), [manual review and replacement](../tests/coordinator.test.mjs), [lost replies](../tests/dispatch.test.mjs), [operator grants](../tests/operator.test.mjs) and [PR mismatches](../tests/pull-request.test.mjs).

I also used the regular `Journal` with SQLite `:memory:`, the tool-session pattern in the Coordinator tests and [synthetic inputs](../tests/fixture.mjs). These disposable probes left the regression suite unchanged.

| Reproduce without a daemon | Observed implication |
| --- | --- |
| Prepare one marked request. Call `project_create` twice identically, bind a replacement, then compare helper intake with a direct repeat through the replacement's tools. | One project before transfer. The old tools refused access and the helper returned the original number. Direct replay created **two projects in total**. Receipts use actor plus key, and the actor includes ownership revision. The helper also accepted the old address with a matching idle snapshot. No message was sent. |
| Give the parent one question, one check and a PR. Add a child gated only by that PR. Record a manual report and passing check. Inject an already-merged HTTP response into `refreshPullRequest`, then simulate operator approval and revocation with `answer`. | The open question allowed reservation. Before approval the child stayed blocked. After approval the parent was Done with the question still open and the child was Ready. Revocation blocked both. The plugin records observation time and discards GitHub's merge time. **The order of approval and merge remains unproven.** No worker started. |

The dashboard's **Needs attention** includes open questions and missing effective approvals. A PR can appear before checks pass or after revocation, even though the helper refuses a fresh question. An uncertain send alone need not appear there. Use Blocked as well. If a question must stop work, record an explicit blocker.

**Earlier trials, reviewed separately.** The [independent transport trial](phase-2-dispatch-results.md) used authenticated Codex with a different plugin and simulated decisions. It counted 12 workers, 10 opening inputs and 10 starts. [Phase 2.5](phase-2.5-results.md) exercised the installed path with simulated terminal input, scripted Codex responses, Chromium and real public PR reads. The matching change events were simulated. [Phase 3](phase-3-results.md) ran the scripted review, rework and replacement scenario separately from local queued messaging. The PR head stayed fixed through rework. Fixture migration became eligible with zero starts, and the ordinary Journal still blocked it.

This review ran no daemon, client, live dispatch or external approval. The prior runs leave isolated human consent, authenticated execution through the integrated dispatcher, live matching PR events, remote provenance, Mac execution, callback transfer and a confirmed single return across the entire scenario unproved. A same-account process can answer a terminal challenge or change SQLite. The terminal does not establish human identity.

## Deferred standalone intake checks

When addressing standalone duplicates, use **one identity per forwarded request UUID in that SQLite Journal**. Keep the current six tools, operator-supplied route and approval flow. Use the original creation payload to detect conflicts. Keep ordinary revision-scoped edit receipts unchanged. A UUID identifies a request, never its sender's authority.

1. With two SQLite connections, submit the same marked request concurrently. Lose one reply, reopen the database, transfer ownership and replay through the new tools. Observe one project ID, one mission set and one creation event. The previous session still fails authorization.
2. Reuse the UUID with changed source, return address, goal, instructions or submitted plan. Reject the conflict without adding or changing work. A distinct UUID for a similar goal remains valid.
3. Reopen an existing marked project after changing local defaults. The helper resumes the saved instructions and latest progress. Direct identical intake resolves to the same project. Ambiguous pre-existing duplicates require inspection and preserve both records.
4. Force a failure halfway through intake. Verify no partial plan or orphaned request claim remains. Retry once successfully. Confirm that replay causes zero worker starts, messages, decisions or extra final intents.
5. Add these cases to the Journal and Coordinator suites and rerun typecheck and the full suite. These checks cover local intake only.
