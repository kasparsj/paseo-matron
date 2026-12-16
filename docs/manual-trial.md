# First working slice

The [Phase 1 results](phase-1-results.md) record the completed fixture trial, including provider limits and manual recovery steps.

The trial succeeds when a replacement coordinator can finish the library, docs and migration example from [the roadmap](ROADMAP.md) without a chat summary, an extra worker or a premature migration. Use disposable projects and simulated PR facts. Keep production changes, live merges and automatic launches outside the trial.

Use the [reuse decision](reuse-decision.md) to choose which existing handlers to include. The [standalone probe](standalone-probe.md) supplies a working in-memory client to replace with the persistent store.

## Build in order

1. **Verify storage on Ubuntu.** Try a single SQLite file outside the plugin install tree using the plugin runtime's built-in SQLite support. Verify a transaction, reopen after plugin reload and rollback on failure. Confirm the actual runtime and persistent data location first. If unavailable, record the missing capability before choosing another backend. Keep the client and remote hosts free of writable replicas.
2. **Implement Journal without a provider.** Create the records below and test them against a temporary store. Apply each accepted change and its history entry in one transaction. A repeated request from the same actor with the same key and payload returns the original result. Reject changed payloads under that key. Reject stale revisions and dependency cycles. Verify that a failed intake leaves no partial plan.
3. **Connect one coordinator and a screen.** Use a server-owned binding selected by the operator. Offer `project_create` for atomic intake with initial missions, `project_list` for recovery, `mission_create` for follow-up work, `mission_list` across projects, `mission_get` for detail and `mission_update` for typed changes such as attaching evidence or recording a blocker. Do not expose arbitrary row patches. Keep user decisions outside agent writes. Use the same read model for a sidebar entry opening a screen with questions, ready work, active work and blockers. Show the next action, owner, evidence and last refresh. Disable changes on stale data.
4. **Run the manual script below.** Use a short role prompt in the trial. Delay a reusable skill and unattended workers until the behavior is repeatable. Record where a human had to reconstruct missing facts.

## Minimum durable facts

| Record | Needed after a restart |
| --- | --- |
| Project | ID, goal, scoped instructions, source and return conversation addresses, current coordinator address and ownership revision |
| Mission | Project ID, acceptance checks, task and milestone progress, explicit dependencies, open questions, blocker, evidence links, reviewer, next action and revision |
| Attempt | Mission, role, stable attempt ID, approved plan revision, destination server and workspace, worker agent when known, separate creation and task delivery outcomes |
| Decision | Kind, scope, revision, trusted source, answer and time. Bind launch to target, runtime and task. Bind merge to repository, PR, head and base. Store the observed merge separately. |
| Activity | Ordered change number, actor, request key, affected record and change summary. Keep the latest pending generation and last acknowledged generation per project. |

Compute readiness from current facts. A mission can be ready for a decision while still ineligible to launch. Require satisfied prerequisites, current authorization where required, a reachable target and no active or uncertain attempt. Treat worker completion as a request for verification. A failed check keeps work open. A replacement coordinator takes ownership by an explicit operator action that increments the ownership revision. Reject old-owner writes even from a still-open tool session.

For the first fixture, inject simulated human decisions through the test harness. A real decision needs a verified human input path before enabling any privileged action. Agent-reported consent alone cannot unlock it.

## Manual script and expected results

> Coordinate the recorded project. Read the current plan first. Keep implementation and independent review in separate agents. Record each attempt before contacting a worker. Report evidence and unresolved decisions to the requesting chat. Stop on uncertain delivery. Do not merge.

1. Submit the same intake twice. Expect one project, one library mission, one docs mission and one Mac migration mission. Only library and docs have no prerequisite. Give each a named check.
2. Record separate worker attempts. Use a readiness-only first prompt, bind each returned address, then queue the task. Record receipt separately from results. On a missing reply, mark the attempt uncertain and inspect it before taking further action.
3. Have a separate reviewer fail one library check. Route the finding to the same worker. Let docs finish independently. Record the fix and successful recheck. Confirm that a review does not grant merge permission.
4. Replace the coordinator. From Journal alone, reconstruct the requester, outstanding decision, current workers, completed checks and blocked migration. Try a write from the former owner and verify rejection.
5. Exercise independent fixture cases for a denied launch, changed PR head, approval alone, closed unmerged PR and wrong repository. Each leaves migration unstarted. Supply a matching approval and verified merge plus any required launch consent. Expect exactly one eligible migration. Replaying the same observation must not create another attempt.
6. Simulate an unreachable authority and a newer event arriving during acknowledgement. Show stale status, hold launches and retain the newer change on reconnect. Send the final fixture briefing to the simulated requester with links to evidence and any unresolved work.

### Approval screen detail

The Matron Web card (`matron-launch-approval-web/src/journal/agent-spawn-card.tsx`) and test (`matron-launch-approval-web/test/unit-tests/journal/agent-spawn-card-test.ts`) at `cd793be` distinguish a temporary prerequisite failure from a settled answer. Preserve that distinction. On a temporary block, show the reason and allow review of the same request. After a lost reply, refresh the decision before retrying. If the proposal changed, require a new decision. Never infer approval from a dismissed card.
