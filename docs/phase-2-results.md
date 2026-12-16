# Phase 2 implementation and checks

16 December 2026 · [Workflow](implementation-workflow.md#phase-2--bridge-and-automatic-continuation) · [Public source checks](upstream-bridge.md#phase-2-checks-before-dispatch)

**Phase 2 baseline.** The server could dispatch through an explicitly supplied transport. At this stage the installed plugin only observed existing managed turns. [Phase 2.5](phase-2.5-results.md) subsequently added operator decisions, explicit local dispatch and PR subscriptions. This implementation passed with a scripted provider. The [independent verifier](phase-2-dispatch-results.md) qualified the local Ubuntu Codex transport for one opening send. That run used a separate plugin and simulated decisions. The integrated controller has no verified human approval channel.

| Route | Create and recover | Confirm delivery and observe |
| --- | --- | --- |
| Disposable Ubuntu, scripted echo | A caller-selected ID and stable key produced a promptless worker. A new controller found it by ID. | One opening input and one start. The local completion hook matched the turn. History recovered delivery after a missed hook. |
| Ubuntu SDK to Codex `gpt-6-luna` in `auto` mode | Independent transport test passed promptless creation, identical keyed replay, concurrency and restart. | Six SDK inputs preserved both IDs. Local hooks observed turns. The real provider has yet to run through this controller with trusted approval. |
| Agent-scoped MCP to Ubuntu Codex | The verifier created workers via SDK. | The caller received callbacks but cannot preselect the opening message ID. Keep opening sends manual. |
| Ubuntu to MacBook | No disposable registered destination, workspace or remote test provider. | No remote calls, hooks, callbacks or disconnect results. No target installation. |

The independent check counted 12 live workers, 10 opening inputs, 10 starts and zero unauthorized starts. It found two creation hooks for one worker. Count distinct worker addresses and verify history. See the [earlier route investigation](dispatch-results.md) for separate callback, permission and daemon restart controls. This run replaced controller processes and reloaded the test plugin. It did not restart a running daemon.

## Stored behavior

- [Journal](../server/journal.ts) keeps the existing SQLite schema. Optional fields extend mission JSON. A transition reads the latest project under a write lock, saves a changed mission and increments its revision and the pending project generation with an activity entry. An unchanged reconciliation produces no new activity. An acknowledgement covers only the inspected generation.
- [Dispatch](../server/dispatch.ts) reserves one worker against the coordinator, mission revision and exact server, workspace and runtime. It saves the planned agent UUID separately from the binding. The attempt UUID is the creation key. Before each external write it commits an uncertain state. Only the caller that changed the state can make that call. A crash in this interval can leave a manual investigation even if nothing reached the target.
- [Local SDK transport](../server/local.ts) creates without a prompt. It checks the daemon, workspace, worker, workspace directory, provider/model, idle or closed state and empty history before binding. Before sending, the controller rechecks the worker, route availability, ownership, authorization and dependencies. A fake transport tested capacity refusal. The local adapter checks workspace availability and has no provider quota signal. It commits the message ID before the queued send. Acknowledgement from the SDK, a matching timeline entry, a turn outcome, a report and a passed check are separate facts.
- Recovery reads the same worker. One complete page of up to 100 entries must contain exactly one user message with both IDs matching the saved ID, exact task text and a turn ID. Missing, partial, duplicated or contradictory evidence stops progress. A matching [turn hook](https://paseo.sh/docs/plugins/hooks.md#agentturnafter) can record completion, failure or cancellation. Idle alone proves none of them. A missed outcome stays unresolved. Failure and cancellation block the assignment. Agent updates cannot replace a managed binding, declare receipt or clear uncertainty.
- Pending work survives missing capacity. A subsequent controller call can recheck the same attempt. There is no background polling, wake scheduler, resend or replacement worker. Inspect uncertain attempts manually with the bound worker and Journal history. Keep a failed or ambiguous assignment blocked until independently resolved.

## Decisions and PR checks

The server decision function requires a mission ID, plan revision, current mission revision and exact scope. Launch covers the role, server, workspace, runtime and task. Merge covers the repository, PR number, head and base. A later denial or revocation blocks the corresponding action. Managed launches always need explicit launch approval. The test harness simulates operator input in disposable databases. No verified human input channel exists. Do not expose this function through an agent or trust a source string supplied by a caller. The installed Journal retains historical fixture rows but ignores them for authorization.

A PR notification can call `refreshPullRequest` with a mission number. The handler invalidates the old result before the read and ignores superseded replies. It gets the expected scope from Journal. Dispatch rechecks PR gates before creation and again before sending. The [reader](../server/pull-request.ts) uses an anonymous, time-limited [GitHub GET](https://docs.github.com/en/rest/pulls/pulls#get-a-pull-request) against a fixed origin without redirects. A matching closed PR needs an explicit merge flag, timestamp and merge commit. Invalid, stale or unavailable evidence fails closed. The code never merges.

During review the live reader returned unknown for a merged PR because [GitHub removed the merge commit field](https://docs.github.com/en/rest/about-the-rest-api/breaking-changes) in API version `2026-03-10`. The reader now pins `2022-11-28`. A read of [Matron Bridge PR 225](https://github.com/Matronhq/matron-bridge/pull/225) verified merge commit `67b6d30ae9f9579e803dbca86a9ef9d4f4221cf3` and rejected a different expected head. Plan a replacement before [support ends on March 10, 2028](https://docs.github.com/en/rest/about-the-rest-api/api-versions). No live subscription was installed.

The local adapter now explicitly requests Codex mode `auto` and refuses to bind or reconcile a Codex worker whose mode differs or is unknown. The regression test uses a mock SDK. The independent real Codex run used this mode in a separate plugin.

## Verification

Run `npm run typecheck` and `npm test` with the [existing tooling](phase-1-results.md#local-tooling). Typecheck and all 54 tests passed. The [dispatch tests](../tests/dispatch.test.mjs) use temporary homes, independent SQLite connections and fake transports. The [PR tests](../tests/pull-request.test.mjs) cover wrong identities, changed head, unmerged closure, malformed evidence, HTTP errors and timeout. The client audit matched three generic types only. A component harness checked decision labels in wide light and compact dark layouts with simulated host UI components. No new browser or native app trial was run.

### Disposable Ubuntu run

1. Follow the [isolated daemon setup](dispatch-results.md#how-to-repeat-the-ubuntu-run). Use a new home with plugins enabled from creation, relay disabled, a private Unix socket, empty workspace and scripted direct provider. Verify the home, socket, server ID and switch. Typecheck a separate copy before installing or reloading it. Check `plugin ls` after each operation.
2. Keep the provider and driver outside the checkout. Use a provider/model pair for the SDK runtime. Let the provider echo the user input with its client message ID and log each started turn independently. Follow the [tool replay](upstream-bridge.md#phase-2-checks-before-dispatch) first. The same records and blockers survived the Phase 2 reload.
3. In a disposable controller open the same Journal, supply a simulated decision and construct `Dispatch` with `localTransport(paseo, route)`. Reserve once. Wrap either transport write to await its result and then throw. Start a new Node process with the stored mission and attempt IDs after each discarded reply. Compare the SDK agent list and timeline with the provider's start count.
4. Force a missed hook by disabling only the disposable Matron plugin during delivery. Enable and reload it before two competing recovery calls. Separately close the SDK client after allocation, run recovery, revoke scope, acknowledge the old generation and reconnect.

| Case | Matching workers | Inputs / starts | Observed result |
| --- | ---: | ---: | --- |
| Lost create, simulated offline read, lost send and competing recovery | 1 | 1 / 1 | The turn hook recorded completion. Mission remained active. |
| Disconnected SDK client, revocation, reconnect and two recovery calls | 1 | 0 / 0 | Worker remained idle. Acknowledging 5 left 6 pending before reconnect. |
| Repeat lost create and lost send with the hook enabled | 1 | 1 / 1 | Exact message ID and turn matched. No extra task. |
| Lost replies with plugin disabled for the turn, reload and duplicate recovery | 1 | 1 / 1 | Delivery recovered. No outcome inferred from history. |
| Repeat after adding the workspace directory check | 1 | 1 / 1 | The matching hook recorded completion. No extra task. |

The final independent count was six agents including the tool caller. The five workers had four opening tasks and four provider starts. A preliminary provider-only SDK configuration failed before allocation and remained uncertain. The corrected trial used a new mission with the required provider/model pair. The isolated host directory had zero remote registrations and rejected an absent target. These are local controls only.
