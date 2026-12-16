# Dispatch recovery results

16 December 2026 · [Research questions](research-handoff.md) · [Phase 2 workflow](implementation-workflow.md)

**Keep real dispatch manual on both routes.** One Ubuntu plugin recovered a promptless worker and a single opening task on an isolated Ubuntu daemon. The provider was an echo fixture that explicitly preserved message IDs. No authorized disposable MacBook route was available.

| Route | Creation and binding | Prompt delivery | Events and installation |
| --- | --- | --- | --- |
| Ubuntu → Ubuntu | **Passed in fixture.** Caller UUID, explicit workspace and stable creation key survived replay. Zero turns before binding. | **Passed for a positive match.** One stored user message and one start after a dropped reply. Real provider behavior and safe resend after missing evidence remain untested. | **Passed locally.** Hooks ran on the origin, which was also the target. An agent-scoped callback reached the requesting agent. No second installation needed. |
| Ubuntu → MacBook | **Untested.** No registered disposable destination in the test daemon. | **Untested.** No authorized remote workspace, echo provider or independent history reader. | **Untested.** No Mac hooks, callbacks, disconnect or recovery measurements. Defer a Mac installation. |

## Ubuntu observations

Ubuntu 24.04.4 LTS, Node 22.22.0, installed Paseo CLI, daemon, client and plugin 0.19.2. The daemon, plugin RPCs, SDK, local MCP calls, queue, storage, lifecycle hooks and restart were real. The direct provider, approval decisions, pending generations and controller store were test fixtures. No provider account, real repository task or production service was used.

### Worker counts

One empty directory workspace, one custom server plugin, 13 unique worker attempts and two separate callback callers. Each row began with zero matching workers and zero matching timeline entries. A separate daemon client checked the exact ID in the agent list, then checked the worker's entire short timeline. Every worker had **zero rows and zero task starts at binding**. The store held the server, workspace and agent IDs before the separate send step. Totals include callers in the agent column only. The first caller preceded the first row. The second was created after plugin reload.

| Case in run order | All agents before → after | Worker rows before → after | Task inputs / starts | Result |
| --- | --- | --- | --- | --- |
| Drop create reply, replay, change title, bind, drop send reply | 1 → 2 | 0 → 2 | 1 / 1 | Passed. Same ID, changed title conflicted, one exact echo. |
| MCP completion | 2 → 3 | 0 → 2 | 1 / 1 | Passed. First read was early. |
| Two simultaneous identical creates | 3 → 4 | 0 → 0 | 0 / 0 | Passed. Two matching replies, one create hook. |
| Revoke after binding | 4 → 5 | 0 → 0 | 0 / 0 | Passed. Replacement controller read `revoked` and refused to send. |
| Replace controller after intent only | 5 → 6 | 0 → 2 | 1 / 1 | Passed. Reopened intent produced one bound worker and echo. |
| Bind, lose route, revoke while offline, reconnect | 6 → 7 | 0 → 0 | 0 / 0 | Passed. One binding, generation 2 pending, 1 acknowledged. |
| Drop send reply, reload plugin, reread | 7 → 8 | 0 → 2 | 1 / 1 | Passed for history. Session changed from idle to closed. |
| MCP cancellation | 9 → 10 | 0 → 1 | 1 / 1 | Passed. No assistant reply. |
| MCP failure | 10 → 11 | 0 → 2 | 1 / 1 | Passed. Second row was a system error. |
| MCP permission, then deny | 11 → 12 | 0 → 1 | 1 / 1 | Passed. No tool ran. |
| MCP completion with bounded polling | 12 → 13 | 0 → 2 | 1 / 1 | Passed on read 5 of 12. |
| Drop create reply, restart test daemon, replay | 13 → 14 | 0 → 0 | 0 / 0 | Passed. Same ID after restart, changed title conflicted. |
| Drop send reply, restart test daemon, reconcile | 14 → 15 | 0 → 2 | 1 / 1 | Passed. Same message ID, marker and turn. |

After the restart, all 15 agents remained and all 13 worker IDs matched completed creation receipts at revision 2. A completed receipt also existed for the failed worker. The 13 workers had **16 timeline rows, 9 task inputs, 9 provider starts, 9 matching turn-start hooks and 0 unauthorized starts**. No opening task was resent. All 13 sessions then read `closed` because the provider had no session persistence. History still matched, with no gaps or older pages. Resuming provider execution across restart is untested.

Four SDK sends produced four literal `user_message` rows. The supplied `messageId` matched both `item.messageId` and `item.clientMessageId`. Five MCP sends produced zero literal user rows and five `tool_call` rows named `agent_message`, including in the canonical projection. Each had the marker and a `callId` equal to `paseo-agent-message:` plus the returned message ID. The MCP tool chose that ID. A lost MCP receipt would remove that lookup key from the caller. Do not equate these two delivery paths.

### Notifications and reads

The plugin saw one `agent.create.after` per worker. SDK creation reported `accepted → agent_ready → completed` and replay reported `completed`. These events describe creation. Direct SDK sends generated no finish callback to the test caller. For the other five sends, the disposable caller used its own agent-scoped `send_agent_prompt` with `notifyOnFinish: true`. Six notifications appeared in the callers' histories, separate from the worker rows. The recovering controller ignored callback content and queried the worker independently.

| Worker case | Local turn hooks per worker | Caller notification | Fresh worker read before restart |
| --- | --- | --- | --- |
| Complete, including polling repeat | 1 before, 1 completed | 1 `agent_finished` each | Idle, finished, echo present |
| Cancel a held turn | 1 before, 1 canceled | 1 `agent_errored` reporting cancellation | Idle, finished, no echo |
| Provider fails | 1 before, 1 failed | 1 `agent_errored` reporting failure | Error with fixture error |
| Harmless echo permission | 1 before, 0 terminal while pending, 1 canceled after denial | 1 `agent_needs_permission`, then 1 `agent_errored` | Running with 1 pending request, then idle with 0. One permission hook before and one after. |

**Failed as a completion test.** Idle plus `attentionReason=finished` described both cancellation and success. A first read after queued acceptance also showed idle with no input. Five reads 250 ms apart still saw no input in the cancel, failure and permission cases. Later reads found one each. In a separate completion case, polling every 500 ms for at most 12 reads found the matching input and echo on read 5 while the caller still had no new notification. The callback arrived later. These intervals describe this run only.

**Recovery rule.** Persist intent, exact destination and expected ID first. Bind only after verifying the returned address, workspace and empty history. Recheck approval and prerequisites immediately before sending. Save the message ID and send intent before the call. After silence, verify the bound worker, marker, ID and turn in history. Treat missing, incomplete or contradictory evidence as pending. Do not replace the worker, resend, acknowledge newer changes or infer mission success from idle. A positive match supports reconciliation. This run did not test duplicate-send suppression.

### How to repeat the Ubuntu run

1. Use a fresh private temporary directory. Clear inherited service settings with `env -i`, retain the executable search path, and set fresh `HOME`, XDG directories, `TMPDIR` and `PASEO_HOME`. Initialize only the new home with root `pluginsEnabled: true`, `daemon.listen` set to an absolute Unix socket inside the fixture and `daemon.relay.enabled: false`. Run `paseo daemon run --home "$PASEO_HOME"` in the foreground. Match home, socket and server ID with `paseo daemon status --home "$PASEO_HOME" --json`. Target the fixture socket for client operations and the explicit fixture home for local daemon operations.
2. Run `paseo --host "$socket" workspace create --isolation local --path "$empty" --json`. Scaffold a disposable server-only plugin with `paseo plugin init`. Keep the generated version floor. Use the already installed SDK, Zod, TypeScript and existing Node declarations. Run `npm run typecheck` before path install and reload. Check the fixture switch first and verify `plugin ls dispatch-probe` reports running each time.
3. In the same plugin register a [direct provider](https://paseo.sh/docs/plugins/providers.md) with one echo model, `prompt.message` and `permission`. For each unique random marker emit a user item copying the client message ID, a prompt result with a fresh turn ID and one started event. After 350 ms echo and complete, hold until interrupted, fail with a fixed error, or request permission for a no-op echo and cancel on denial. Log turn IDs independently. Observe create, turn and permission [hooks](https://paseo.sh/docs/plugins/hooks.md). Limit the fixture to its own agents and synthetic data.
4. Use a server RPC with the supplied `paseo`. Compare `hosts.list().self.serverId` with the fixture identity and verify the exact workspace path and ID via `workspaces.list()`. Use a separate socket client for independent `fetchAgents`, `fetchAgent` and `fetchAgentTimeline` reads. Use a fresh Node controller for each step. Flush each attempt to a temporary JSON file and rename it into place before exiting. Keep the planned UUID separate from the confirmed binding.

```ts
// Separate RPC steps. Reuse exactly the saved creation inputs for replay.
const create = () => paseo.workspaces.ref(workspaceId).agents.create({
  config: { provider: "echoprobe/echo" }, title: "probe",
  agentId, idempotencyKey, onEvent: recordPhase
})
// Single create or Promise.all([create(), create()]) for the race.
// After binding, permission recheck and saved send intent only
await paseo.agents.ref(agentId).send(marker, { messageId, activeTurnBehavior: "queue" })
// Replacement controller reads the same worker without sending
const worker = paseo.agents.ref(agentId)
const snapshot = await worker.refresh()
const page = await worker.timeline.refetch({ limit: 100, projection: "canonical" })
```

5. Drop a reply by letting the RPC finish and discarding the result before the next controller starts. Inspect independently. Retry creation with identical inputs and then vary only the title. For callback cases use the fixture caller's supplied local MCP connection instead of SDK send. Interrupt with `cancelAgent` or deny via `respondToPermission`. Compare the target and caller histories with the hook log. Ignore callbacks during recovery to simulate a missed wake.
6. Reload the fixture plugin once. For the outage stop only the disposable daemon after verifying its PID, home, server ID and socket. Both recovery clients failed during local connection setup because the fixture credential file was absent. Revoke in the controller store while down. Start the same test home again, check identity, replay only the lost create and refetch the lost send. The agent count held at 15, including two callers. The outage was graceful. Network partitions and termination during allocation remain untested.

## Ubuntu → MacBook

The isolated origin listed **0 registered remote hosts**. Requesting a synthetic absent server through `hosts.client` failed with `host_unknown` and left the count at 15. This negative control is local. The [earlier observation](paseo-runtime.md) of MacBook 0.21.5 and the [roadmap](ROADMAP.md) observation of 0.21.3 establish neither current version nor authorization. There were **0 Mac requests**. Remote worker and timeline counts are unknown.

| Mac case | Result and specific blocker |
| --- | --- |
| Resolve workspace, promptless keyed creation, selected ID, replay and concurrency | Untested. No authorized disposable registration and workspace to verify address or count workers. |
| Bind, revoke, drop send reply and recover | Untested. No remote echo provider or independent target timeline to establish zero turns or message identity. |
| Complete, cancel, fail, permission, callback recipient and bounded reads | Untested. No agent-scoped disposable remote session or target observer. |
| Disconnect, restart, restore and recheck pending work | Untested. No controlled Mac link or disposable daemon to interrupt. |
| Remote installation | Undetermined. No measured remote read gap justifies installation. |

For a future authorized pair, start with the Ubuntu plugin only. Acquire `await paseo.hosts.client(serverId)`, check the returned host's self ID and workspace, run the same table with an independent Mac reader, and dispose the derived client. The [connected-host contract](https://paseo.sh/docs/plugins/reference.md#connected-hosts) says target lifecycle hooks are not forwarded to the origin. The installed `server/dist/server/server/agent/tools/paseo-tools.js` registers remote prompt notifications for an agent caller before forwarding. Neither fact proves callback delivery. Test bounded reads after missed notifications first. Consider a target observer only for a demonstrated gap that needs target-local events or tools. Keep one authoritative store.

**Simulated compatibility check.** In the installed `client/dist/creation/index.js`, instantiate `CreationClient` with a recording `legacyAgent` and `supports("creationLifecycle")` false. With and without `agentRequestReceipts`, caller-selected IDs failed before any backend call. Of two promptless calls across the two profiles, only the receipt-capable one retained the key. Both prompted calls dropped it. With modern support, reject the first request with `DAEMON_CONNECTION_LOST`, call `reconnect()` and return a completed snapshot from `observe`. One submission and one observation recovered the identity. These simulations exercised only the Ubuntu client.

## Receipt controls

**Passed with simulated resources.** Run the [original receipt check](paseo-runtime.md#repeatable-receipt-check) unchanged from the installed CLI's `node_modules/@getpaseo` directory. It printed `PASS 2`. Two concurrent callers shared one failing allocation call and one assigned ID. With no registered resource, `outcomeUnknown=false`. A changed title conflicted. Retrying in a new service kept that ID. A failure with the resource reported present gave `outcomeUnknown=true`. Another service replayed that uncertainty without a third call. An assigned ID alone does not establish a worker.

For the success extension run the following twice in separate Node processes with the same fresh, absolute `ROOT`, using `node --input-type=module` on standard input from the same package directory. The first process exits after completion. The second validates the saved resource and changes one request field. The recorded result was **one creation call, one identity, two completed reads at revision 2 and one conflict**. This internal import is only for the component test.

```js
import { CreationService } from './server/dist/server/server/creation/index.js'
import { existsSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const root = process.env.ROOT
assert(root?.startsWith('/'))
const file = root + '/identity', calls = root + '/calls'
const replay = existsSync(file)
const service = new CreationService(root + '/receipts', console,
  async s => assert.equal(s.agent.id, readFileSync(file, 'utf8')))
const input = {
  kind: 'agent', key: 'ok', request: { title: 'trial' }, hasAgent: true,
  exists: async () => existsSync(file),
  createAgent: async (id, _, ready) => {
    appendFileSync(calls, id + '\n')
    writeFileSync(file, id, { flag: 'wx' })
    const now = new Date().toISOString()
    const flags = ['Streaming', 'SessionPersistence', 'DynamicModes',
      'McpServers', 'ReasoningStream', 'ToolInvocations']
    const agent = {
      id, provider: 'probe', cwd: '/tmp', workspaceId: 'fixture', model: null,
      createdAt: now, updatedAt: now, lastUserMessageAt: null, status: 'idle',
      capabilities: Object.fromEntries(flags.map(k => ['supports' + k, false])),
      currentModeId: null, availableModes: [], pendingPermissions: [],
      persistence: null, title: 'trial'
    }
    await ready(agent)
    return { agent, initialPromptStarted: false }
  }
}
const result = await service.create(input)
assert.equal(result.phase, 'completed')
assert.equal(result.agent.id, result.agentId)
assert.equal(readFileSync(calls, 'utf8'), result.agentId + '\n')
if (replay) await assert.rejects(service.create({
  ...input, request: { title: 'changed' }
}), /agent_request_key_conflict/)
console.log(result.phase, result.revision, replay)
```

## Matron controls

### Reference versions

These controls used earlier research checkouts. They are separate from the public Bridge snapshot bundled with the plugin.

| Component | Private default → launch | Observed difference |
| --- | --- | --- |
| Bridge | `21259718e598` → `62b61530c357`, 4 commits | Adds launch proposals, claim tokens, validation and exact-runtime capability advertisement. |
| Journal | `2587802ca2db` → `a657abe59749`, 5 commits | Adds grants, claim schema, release diagnostics, parked-card updates and capability checks. A launch proposal returned HTTP 400 on default and 200 on launch. Default lacked the claim column and returned 404 for the grant POST. |

### Consent and worker counts

**Passed in disposable Matron fixtures.** Real local Bridge and Journal processes used a temporary database and fake Codex. The Bridge integration test (`matron-launch-approval-bridge/test/project-continuation.integration.test.js#L365`) first forces a tracker failure, leaving zero C requests. Journal then crashes after committing C but before broadcasting the card. Reconnect and replay leave one pending request and zero turns. Answering it returns 200, then 409 on a second answer.

| Case | Stored permission events | Distinct tracker items | Attempt rows | Distinct bound workers | Opening turns |
| --- | ---: | ---: | ---: | ---: | ---: |
| A, B and recovered C, each after consent | 1 | 1 | 1 | 1 | 1 |
| Parked first launch after grant | 1 | 1 | 1 | 1 | 1 |
| Next eligible launch under grant | 0 | 1 | 1 | 1 | 1 |
| Revoked before reservation, before manual answer | 1 | 1 | 1 | 0 | 0 |
| Same race after manual answer | 1 | 1 | 1 | 1 | 1 |
| Separate manual launch | 1 | 1 | 1 | 1 | 1 |

The held join returned 409. The manual answer reused the same request. The final seven missions had six cards and seven bound workers. Coordinator `consent_decisions` audit rows were zero for this user-tap and grant path.

**Duplicate trigger reproduced in isolation.** In each pinned Journal version, start a fresh test fleet for each variant of the managed ask (`matron-launch-approval-journal/test/project-continuation-http.test.js#L294`). Send twice with identical task, caller, directory and destination but distinct transport request IDs. Count before approving.

| Wire request on each version | Cards / items / attempts / bound workers |
| --- | --- |
| `project_spawn_request`, same `mission_num`, `dispatch_attempt: 1` | 1 / 1 / 1 / 0 |
| Ordinary `spawn_request`, omit both mission and attempt | 2 / 2 / 2 / 0 |
| Old `spawn_request` naming a managed attempt | Rejected with `bad_request` before writes, 0 / 0 / 0 / 0 |

Bridge selects the operation by dispatch attempt (`matron-launch-approval-bridge/lib/agent-spawn.js#L358`). Dropping managed identity makes two ordinary requests. The handoff does not give the historical request pair or exact mixed revisions. The API mismatch was reproducible. **The cause of the historical duplicates remains unknown.**

The Journal mismatch assertion (`matron-launch-approval-journal/test/project-continuation-http.test.js#L993`) covers a different trigger. A target returns `grant_runtime_mismatch` on automatic start before reservation. Both a new and a previously parked request release the claim, retain attempt 1 and reopen the same item for manual consent. Each has one stored permission event and zero bound workers at that point. Reconnecting from the parked card sequence yields only the update, zero new permission events. Replaying both asks leaves two total start RPCs across the two missions. Targets without v2 enforcement (`matron-launch-approval-journal/test/project-continuation-http.test.js#L831`), including token-only targets, stay manual with zero automatic starts.

### Reproduce the controls

Use `GIT_OPTIONAL_LOCKS=0 git -C "$repo" status --porcelain=v1 -uall`, `branch --show-current` and `rev-parse HEAD`. Extract each pin with `git -C "$repo" archive "$pin" | tar -x -C "$copy"` into separate fresh directories. Copy existing dependencies with `cp -a --reflink=auto "$repo/node_modules/." "$copy/node_modules/"`. Use the private Bridge dependencies and launch Journal dependencies. From the temporary parent directory, use a temporary home with cleared service settings.

```bash
(cd bridge && MATRON_JOURNAL_CHECKOUT="$(realpath ../journal)" npm test -- \
  test/project-continuation.integration.test.js test/approval-gate.test.js \
  test/auto-resume.test.js test/crash-recovery.test.js)
(cd journal && node --test \
  --test-name-pattern='managed attachment|grant writes|target without the claim|runtime mismatch|revoke before reservation|replay and continuation|Journal restart preserves' \
  test/project-continuation-http.test.js)
```

In a copy, use the test's `readDb` and fake turn trace at each checkpoint. Filter `agent_spawn_requests` by mission, count rows and distinct non-null `item_id` and `child_convo_id`. Count `events` of type `permission_request` whose JSON `request_id` equals each spawn ID. Match opening tasks in the trace by child and marker. For ordinary requests use the returned spawn IDs. Do not count a replayed WebSocket frame as another stored card.

Node 22.22.0, npm 10.9.4, Vitest 5.1.2. An initial instrumented run passed 52/53 and timed out at the revocation race. A serial retry with a 90-second limit in the copy passed 53/53. A fresh **unmodified** run passed **53/53** in 42 seconds with the original limit. The focused Journal command passed **9/9**, including nested cases. All checks used disposable copies. None identifies deployed versions.
