# Implementation workflow for phases 1–3

See the [Phase 5 implementation workflow](phase-5-workflow.md) for parallel assignments, release order and acceptance checks.

**Scope update.** The standalone design below remains available for Paseo-only users. See the [Phase 5 plan](connected-journal.md) for existing Matron installations.

Build one plugin in small, testable steps. Start with a project that survives a reload. Add automatic dispatch only on routes with verified delivery. Package the coordinator instructions once the manual workflow works.

Use the same [library, documentation and migration scenario](ROADMAP.md#what-the-user-should-experience) in all three phases. Change one thing at a time so a failed run tells us whether the problem is stored state, delivery or coordinator behavior.

## Work that can start together

- **Plugin implementer** owns the plugin scaffold, Journal schema and server contracts. Start with 1A below.
- **Research agent** can take the [dispatch handoff](research-handoff.md) immediately. Start with the [recorded results](dispatch-results.md) and update only the outstanding cases. Use disposable fixtures and leave the plugin source untouched. Phase 1 can finish without live Mac access.
- **UI implementer**, if available, can start 1D after 1B defines the dashboard response and sample data. The plugin implementer owns integration and the end-to-end trial.

For each step, write the smallest failing test or reproducible scenario first. Implement the behavior, run focused checks and record the result against the [roadmap](ROADMAP.md#delivery-plan). For plugin changes, typecheck, load or reload in a test daemon, inspect status and exercise the changed surface. Record simulated and live results separately. Keep the [feature boundaries](feature-coverage.md) unchanged.

## Phase 1 — Journal and manual delegation

| Step | Deliverable | Check before continuing |
| --- | --- | --- |
| 1A. Prove persistence | Minimal plugin on Ubuntu with one server operation that saves and reads a project. Try the runtime's built-in SQLite outside the install directory. | Save, reload the plugin and retrieve the same ID. Force a failed transaction and verify rollback. If storage is unavailable, document the runtime limitation before selecting a dependency. |
| 1B. Build Journal | Implement the [durable records](manual-trial.md#minimum-durable-facts), atomic plan intake, revision checks, ordered history and a shared dashboard query. | Duplicate intake returns the same project. Changed input under the same key, stale writes and cycles fail. Failure on mission two leaves no partial project. |
| 1C. Connect tools | Replace the [probe's fake clients](standalone-probe.md) with Journal operations. Include selected unchanged Bridge files per the [reuse decision](reuse-decision.md). Expose the six roadmap tools only to the current coordinator. | Repeat the seven probe operations, then test multi-mission intake separately. Reject a former coordinator's writes and agent attempts to record user consent. |
| 1D. Connect the screen | Show ready, active and blocked work, questions, owners, next actions and evidence. | Compare screen and tool results for the same project. Verify stale state and disabled writes during an outage. Check compact and wide layouts. |
| 1E. Run the trial | Use a short coordinator prompt, manual worker assignment and simulated approvals and PR facts. | Run the [manual script](manual-trial.md#manual-script-and-expected-results), including independent review, rework and coordinator replacement. |

**Exit check** — A fresh coordinator can recover the requester, workers, evidence, outstanding decision and next action from Journal alone. The migration remains blocked until its prerequisite is verified. Record any manual recovery steps for phase 2.

## Phase 2 — Bridge and automatic continuation

**Public Bridge follow-up.** Phase 1 publication included the source switch. Complete the remaining steps in the [migration checklist](upstream-bridge.md#phase-2-migration-checklist) in a separate change before adding automatic dispatch. Use the ten pinned upstream files and the plugin's own intake validation. Preserve the Phase 1 behavior and Journal data. The isolated 21-test run is preliminary evidence. Verify the current suite and a live disposable plugin reload. Route research can continue in parallel.

1. **Decide which routes qualify.** Read the research results for Ubuntu and Mac separately. Record whether each route supports creation without a task prompt, recovery by stable identity, delivery confirmation and event observation. Keep unverified routes manual. Use a fake transport to test the remaining logic independently.
2. **Implement one local dispatch.** Save intent before creation. Bind the worker's server, workspace and agent IDs before sending the task. Recheck authorization and prerequisites immediately before sending. Store creation and prompt delivery outcomes separately.
3. **Recover after failure.** Drop each reply in turn, restart the controller and replay duplicate or out-of-order events. Reconcile from the target before retrying. An unknown outcome stays visible and blocks another send. Acknowledging an older change must leave newer changes pending.
4. **Connect decisions and PR checks.** Keep launch and merge authority separate. A notification triggers a fresh check of the repository, PR, head, base and merge result. Test revocation, denial, changed head, unmerged closure and unavailable hosts. Keep privileged actions manual without a verified user input path.
5. **Repeat on each remote route.** Run the same failure cases against a disposable worker. Install a target plugin only if the experiment identifies a missing capability that requires it.

**Exit check** — For each automated route, verify one worker and one opening task after a lost reply and restart. Confirm zero unauthorized starts. If only Ubuntu passes, continue phase 3 with manual remote dispatch and report cross-host automation as incomplete.

## Phase 3 — Coordinator skill and end-to-end acceptance

1. Turn the successful trial into a skill covering intake, delegation, independent review, rework, evidence checks, escalations and a linked briefing. Keep permission and dependency checks in the plugin server.
2. Add coordinator discovery, a return address for each request, scoped preferences and explicit ownership transfer. Replace the coordinator mid-review and verify that the old one cannot mutate the project.
3. Test callback-driven follow-up first. Add a bounded heartbeat only for demonstrated gaps. Verify it stops when nothing needs attention and cannot duplicate an assignment.
4. Submit the scenario once from another chat. Let documentation finish independently, fail and repeat the library review, replace the coordinator, then verify the merge prerequisite before migration. Return one final briefing to the originating chat.

**Exit check** — The requester can follow the work from intake to evidence without repeating instructions. Document which steps required human decisions, manual dispatch or simulated evidence. Update the README to claim only behavior verified in the relevant environment.
