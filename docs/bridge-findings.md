# Bridge continuation and approvals

The historical tests used Bridge `62b61530c357` and Journal `a657abe59749`. See the [public source comparison](upstream-bridge.md) for the plugin build.

## What Matron implements

| Step | Existing behavior and source |
| --- | --- |
| Intake and ownership | Intake ties the plan to a user message sequence and a Coordinator conversation. Outcomes can depend on a completed check or a PR merge. Bridge passes the authenticated caller conversation to Journal. Merge evidence comes from the assigned merge owner. Bridge project tools (`matron-bridge-private/lib/projects-tools.js#L159`), intake and continuation schemas (`matron-bridge-private/lib/project-continuation-schema.js`) |
| Pending work | A wake tells the Coordinator to reread pending projects. The Coordinator records results or blockers before acknowledging the generation it inspected. Capacity waits and uncertain writes stay pending. Continuation procedure (`matron-bridge-private/coordinator/procedures/07-continue-project-work.md`) |
| Launch consent and receipt | The proposal records mission, target box, directory, prompt and runtime. The user can grant selected proposal revisions in advance. Readiness still applies. Without a grant, the request waits for consent. Transport request IDs can change across retries. The mission and displayed `dispatch_attempt` identify the managed request. The first receipt is pending. A later outcome supplies the child conversation ID. Bridge spawn request (`matron-bridge-private/lib/agent-spawn.js#L316`), grant fixture (`matron-bridge-private/test/project-continuation.integration.test.js#L45`) |
| Worker start | Journal calls `start_managed` with the spawn ID and, for an automatic grant, a claim token. Bridge confirms mission attachment with Journal before sending the opening prompt. If attachment fails or remains unconfirmed, it stops the new session. Managed start (`matron-bridge-private/lib/journal-rpc.js#L492`), prompt ordering (`matron-bridge-private/lib/journal-rpc.js#L744`), mission join (`matron-bridge-private/lib/missions-tools.js#L413`) |
| Approval boundaries | A merge tap and a recorded merge are separate. The Bridge schema accepts canonical PR URL, head, base and merge evidence. The test uses a synthetic merge fact from the assigned owner and does not query GitHub. Separately, the configured step-up verifier checks signed approvals against pinned keys, freshness, subject and nonce. The launch-grant path checks a Journal reservation. Merge fixture (`matron-bridge-private/test/project-continuation.integration.test.js#L334`), approval verifier (`matron-bridge-private/lib/approval-gate.js`), managed join (`matron-bridge-private/lib/journal-rpc.js#L749`) |
| Recovery | Project state survives restarts through Journal. Bridge's local outcome notification deduplication uses an in-memory marker. Session recovery has its own persisted timer for usage limits, waits while a turn or approval prompt occupies the session, and caps retries for a stale reset time. Crash monitoring records distinct conversations and keeps a bounded log. Outcome handling (`matron-bridge-private/lib/agent-spawn.js#L248`), recovery sweep (`matron-bridge-private/index.js#L11273`), retry policy (`matron-bridge-private/lib/auto-resume.js`), crash monitoring (`matron-bridge-private/lib/crash-recovery.js`) |

## Smallest useful Paseo port

1. Start with manual delegation. Record the approved mission and its Paseo host, workspace and agent IDs. Keep the launch decision, merge decision, verified merge and mission result as separate records. Request a fresh review when the approved action changes.
2. Before automating, prove that the target Paseo API can create a worker without starting its prompt and gives a stable, queryable way to recognize the attempt after a lost reply. Persist intent first, reconcile the returned binding, then submit the prompt. Confirm both API calls independently. An ambiguous create or prompt send stays pending for operator reconciliation until automatic recovery has evidence to proceed.
3. Treat each hook or callback as a reason to reread current facts. Persist the generation considered and acknowledge only that generation. Leave wake-on-LAN, grant batches, provider switching and automatic usage-limit carry-on for later work.

## Checks for the automated path

| Case | Expected observation |
| --- | --- |
| Kill the controller after recording intent. Repeat after worker creation and after prompt acceptance, each time before recording the reply. | It recovers one worker binding when evidence is available. If delivery cannot be determined, it exposes uncertainty and sends no duplicate opening prompt. |
| Disconnect the target host after approval. Revoke approval before it reconnects. | Reconnection does not start the worker from stale approval. A fresh decision remains possible. |
| Approve a merge, push a new head, close the PR without merging, or receive a callback for another PR. | The dependent mission stays blocked in each case. A fresh authoritative check for the bound PR can release it when the merge evidence matches. |
| Send duplicate and out-of-order events. Acknowledge generation N after N+1 arrives. | The newer change remains pending. Ready work on an unrelated mission can still proceed. |
| A worker goes idle after a failed check or a runtime permission request. | The mission retains the failed check or open request and does not report completion. |

## Existing test coverage

The Bridge and Journal integration fixture (`matron-bridge-private/test/project-continuation.integration.test.js#L165`) boots local instances with a temporary database and a fake Codex worker. It covers intake replay, independent work during a merge wait, merge owner checks, restart before wake, transactional consent card failure, retry after a lost reply, stale generation acknowledgement, grant persistence and revocation before reservation. These fixtures exercise Matron. Paseo APIs, real provider work, GitHub verification and cross-host delivery remain separate checks.

Ran with Node 22.22.0 from `matron-bridge-private`. All 53 tests across four files passed in 24 seconds.

```bash
MATRON_JOURNAL_CHECKOUT="$(realpath ../matron-launch-approval-journal)" npm test -- \
  test/project-continuation.integration.test.js test/approval-gate.test.js \
  test/auto-resume.test.js test/crash-recovery.test.js
```
