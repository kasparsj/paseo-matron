# Which Matron code should the Paseo plugin include?

**Scope update.** The standalone design below remains available for Paseo-only users. See the [Phase 5 plan](connected-journal.md) for existing Matron installations.

**Recommendation for the first release, 16 December 2026** — Include the tested Matron Bridge modules unchanged in the plugin server. Give them a small adapter backed by one Paseo-owned Journal on Ubuntu. Keep the existing Matron Journal service out of the first release. This assumes a user can start work from a Paseo conversation without a separate Matron account or client.

## Evidence behind the decision

| Criterion | Standalone plugin | Existing Journal service |
| --- | --- | --- |
| Code retained | The [compiler experiment](standalone-probe.md) bundled 18 unchanged Bridge files. Seven handler operations and two summary functions worked against a fake client. | The [service experiment](journal-adapter-probe.md) kept the backend unchanged on two revisions. It retained atomic intake, replay checks, assignment and dependency state. |
| Starting a project | The plugin can accept a plan using its own caller rules. We still need a trustworthy source for user decisions. | Ordinary project creation worked. Managed intake needed a registered coordinator and a real client-originated Journal event. An agent copy failed with 403. |
| Worker identity | Store the Paseo server, workspace and agent together. Test worker recovery separately. | Map those identities to registered Matron devices and conversations. Ordinary join survived a restart. Automatic launch additionally requires Matron's spawn and receipt protocol. |
| New code and operations | Build durable storage, transactional intake, authorization, dependency checks and recovery. Operate one plugin and back up its store. | Operate Journal, provision devices, connect a trusted user client, maintain identity mappings and reconcile both systems after failures. |
| Best fit | The [roadmap](ROADMAP.md) starts in Paseo, including requests forwarded from other agents. | A deployment where Matron clients must share the same live projects and approvals with Paseo. |

The service retains more backend code. Its user identity requirement changes the first interaction and adds a second system that must agree on who may act. That cost matters more for this workflow than the number of lines retained. If shared Matron projects become a requirement, reconsider the service before building any synchronization. Choose one authority.

## What to include

1. Use the [ten-file public Bridge snapshot and migration checklist](upstream-bridge.md) for Phase 2 onward. The [18-file experiment](standalone-probe.md) describes the Phase 1 baseline only. Keep the upstream files unchanged and put Paseo-specific behavior in the adapter.
2. Keep the demonstrated project and mission list/get handlers, mission create/update and summary formatters where their shapes fit. Use the local adapter for access checks and storage. Whitelist the tested fields. The successful update covered a title change only. Never let a model specify its own caller identity or write an approval through a general update.
3. Treat the demonstrated single-project create as a compatibility check. Implement the trial's multi-mission intake in one transaction. Use the plugin’s `intake.parse` and `validateGraph` for parsing and dependency checks. Remove the private schema dependency during migration. A series of successful individual creates cannot provide rollback of the whole plan.
4. Keep scheduling, host selection, dispatch and delivery checks in the Paseo integration. Avoid exposing Matron-specific commands through detailed output. Do not copy the full Journal dependency tree or mint a client credential for an agent to assert user intent.

## Next implementation check

Replace the in-memory clients in the compiler experiment with a temporary persistent store. Repeat the seven operations, reopen the store and verify identical IDs. Force failure on the second mission, retry the same intake, change the payload under the same key and try a write from a replaced coordinator. Require no partial project, one result on replay, a conflict on changed input and rejection of the old owner. Then run the [manual trial](manual-trial.md).

## Verification boundary

The feature-branch Journal suite also passed 29 tests with `node --test test/project-continuation-http.test.js` in `matron-launch-approval-journal`. Those are Matron regression tests. The standalone experiment used Paseo's installed compiler offline. Neither experiment ran a deployed plugin or dispatched a real worker. The [cross-host handoff](research-handoff.md) remains relevant before automatic launch.
