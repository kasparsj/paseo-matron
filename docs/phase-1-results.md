# Phase 1 trial on Ubuntu

## 1A. Storage

On 16 December 2026 the CLI and disposable loopback daemon ran Paseo 0.19.2 on Ubuntu 24.04.4. The plugin subprocess reported Node 22.22.0. The fixture started with plugins enabled and relay disabled in a separate home. Before installation the RPC failed with “Plugin is not available”.

A temporary server RPC inserted project ID `save` in `$PASEO_HOME/paseo-matron/journal.sqlite` using built-in `node:sqlite`. Inserting `fail` then throwing returned “forced rollback”. After typecheck and plugin reload, the same database returned only `save`. The plugin listed as running. The probe RPC and its test table are outside the final Journal interface. No uptime guarantee follows from this test.

## 1B. Journal

The final server uses one database per daemon home. Project and mission rows have stable numbers and UUIDs. The binding holds the operator-selected coordinator address and revision. A single SQLite transaction covers each accepted change, its ordered activity and the original response for retries. Replaying a request checks the current binding before reading its receipt. Acknowledgements advance only through the generation inspected.

The regression suite forced an error after inserting mission two. No project, mission, activity or receipt survived. A second connection recovered the same IDs and original results. Changed input under the same key, stale revisions, duplicate attempts, missing check references and cycles failed. A worker report alone did not pass a check. A locked database rejected a reservation and recorded zero attempts.

## 1C. Agent tools and Bridge

For the original trial, all 18 JavaScript files under `server/bridge/lib/` came unchanged from `matron-bridge-private` revision `62b61530c357eb45b9b110ca6e645705f2cb6ee7` using the [probe manifest](standalone-probe.md). The [upstream license](../server/bridge/LICENSE) accompanies them. The public build uses the [ten-file upstream snapshot](upstream-bridge.md) instead. No adjacent checkout was edited.

The adapter uses the pinned handlers for single-project creation, project list and lookup, follow-up mission creation, mission list and lookup, and a title change. Project lookup uses `project_list` with `num`. This preserves six tool names. Summary counts come from Journal records. Multi-mission intake uses Bridge schema validation plus local graph checks and one transaction. Other writes use strict changes. No Matron client, identity, message sequence or launch handler is involved.

An unbound scripted agent saw zero Matron tools. A bound agent saw all six through Paseo's injected MCP endpoint. All seven probe operations ran through that endpoint on the disposable daemon. Separate tests exercised an interactive open, a history open, a background agent, mismatched host, agent and workspace, ownership transfer and transfer back. The open hook checks daemon identity. The handler checks the calling agent and workspace and the binding revision. A write checks ownership inside the transaction. A request to record consent failed validation.

## 1D. Dashboard

The web app on the fixture daemon opened Matron from the sidebar in Chromium. A 1440 × 960 light window showed two columns and a 390 × 844 dark window stacked them. The initial dashboard RPC matched the coordinator's project and mission reads. Both showed two ready missions and one blocked migration. The blocked filter showed only migration. A second project later appeared alongside the trial project. The working screen showed conversation links, evidence links, checks, the accepted fixture decisions and merge outcome.

Holding an exclusive SQLite lock caused Refresh to fail. The cached migration remained visible with “Showing stale Journal data”. Refresh after releasing the lock cleared the warning and advanced the timestamp. There are no write controls. This exercised an authority read failure, not a physical network disconnect. Native desktop and phone apps were not exercised.

## 1E. Manual delegation

The operator used the [trial prompt](manual-trial.md#manual-script-and-expected-results) and drove each step through the local Paseo SDK. The fixture provider returned scripted messages and submitted the requested tool calls through the real agent-scoped MCP connection. The following results distinguish transport and storage observations from the simulated work.

| Step | Observed on the disposable daemon | Simulated input or limit |
| --- | --- | --- |
| Intake | Repeating the request returned the same project ID and the same three missions. | Example API, repository, Mac target and evidence URLs |
| Assignment | Recorded each reservation, sent readiness-only prompts, bound separate worker IDs, then sent tasks with queue behavior. Recorded receipts separately from reports. | The operator marked docs delivery uncertain. A duplicate reservation failed. The operator inspected the bound timeline before recording receipt. No real packet loss was induced. |
| Review | A separate reviewer failed the empty-key check. Docs passed independently. The same library worker received the finding and the same reviewer passed the fix. Six library evidence links remained. | Worker reports, changes, checks and review findings were scripted. |
| Replacement | Ownership advanced from 2 to 3. The old open session returned “Not the current coordinator”. After archiving it, a fresh agent read the requester, both workers, reviewer, checks, evidence, pending question and blocked migration from Journal. An early reservation failed. | No prior transcript or chat summary was supplied. The operator inspected structured results. No autonomous reasoning was tested. |
| Gate | Even with both approvals, migration stayed blocked. A matching verified merge made only migration ready. Replaying it left one observation and zero launches. A separate regression reserved once and rejected a second attempt. | Decisions and PR facts came from a local test harness. No real approval, PR change, Mac connection or privileged action occurred. |
| Recovery | Acknowledging generation 33 left generation 36 pending. The simulated requester received the linked briefing in its timeline. The complete project matched after a plugin reload. | The operator sent the briefing and drove reconciliation manually. |

Independent temporary stores covered approval alone, a denied launch, revocation, stale approval, changed head, wrong repository, PR or base, missing merge commit, unverified or closed results and mismatched launch role, runtime, task or destination. Each refused migration. The suite also checked target loss after approval. The plugin has no endpoint for writing consent or PR observations.

The first version of the disposable provider could not reopen a session because it lacked a persistence handle. A fresh coordinator with a preselected ID allowed the trial to proceed. After adding a handle to the fixture, a newly bound agent reopened with all six tools. This gives no guarantee for other providers. The operator still has to choose the coordinator, inspect ambiguous deliveries, record progress, arrange review, confirm the facts and send the briefing. [Separate dispatch research](dispatch-results.md) covers later work. No Phase 2 automation runs here.

## Final checks

All 24 Node tests and `npm run typecheck` passed. After the final reload the plugin listed as running and ready. Both projects from `project_list` matched the dashboard RPC. The library detail summary showed its project number, two distinct conversations and one milestone. The client audit matched three TypeScript generic types and no browser-specific markup or globals. The only plugin startup warning in the final reload concerned experimental SQLite support.

## Local tooling

The scaffold came from `paseo plugin init` in a temporary directory. The manifest retains `>=0.19.2`. Local checks used the installed CLI's SDK, TypeScript and Zod, existing Node and React typings and TanStack Query, plus just the React Native declarations from the local npm cache. The ignored `node_modules/` contains local links and declarations. No dependency or lockfile was added. Those links are machine-specific. A fresh checkout needs equivalent tooling to run the local tests and typecheck. The host supplies runtime modules. Node 22.22.0 marks SQLite and type stripping experimental.

Run `npm test` and `npm run typecheck`. The [Journal](../tests/journal.test.mjs), [tool](../tests/tools.test.mjs) and [trial](../tests/trial.test.mjs) tests use temporary homes. The scripted provider and browser harness lived outside the plugin. The regression suite does not start a daemon or contact providers. Trust is limited to the tool boundary. Code with the same filesystem access as the local operator can change SQLite directly. Keep the fixture separate from real work.
