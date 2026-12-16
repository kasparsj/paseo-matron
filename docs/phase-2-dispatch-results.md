# Phase 2 dispatch verification

16 December 2026 · [Research handoff](research-handoff.md) · [Earlier scripted trial](dispatch-results.md)

**Ubuntu qualifies for one automatic opening send through the local SDK on the tested Codex route.** Persist the attempt, verify and bind the worker, recheck approval, then record send intent before calling Paseo. Recover a lost reply by reading the bound history. **Never send again on ambiguous evidence.** Keep the attempt pending for manual reconciliation. The MacBook route remains manual.

| Route | Creation and binding | Delivery and follow-up | Installation |
| --- | --- | --- | --- |
| Ubuntu SDK → local Codex, `gpt-6-luna` | Passed. Caller UUID, explicit workspace, identical keyed replay and concurrent create recovered one worker. | Passed for a single send and positive history match, including after reload and restart. Missing or conflicting evidence blocks another send. | One origin plugin sufficed. |
| Agent-scoped MCP → local Codex | Used SDK-created workers. MCP creation was outside this verification. | Callbacks worked with a scripted recipient. Keep opening dispatch manual through MCP. The tool assigns the message ID, so a lost receipt can leave the caller without the lookup key. | Same origin plugin. |
| Ubuntu → MacBook | Untested. No authorized disposable Mac endpoint or workspace. | Untested. No independent remote counts or controlled link. | Need undetermined. No evidence warrants a second installation. |

This tests the transport independently of the plugin implementation. The shared checkout started clean on `main` at `2f6e52a3913080034c79dbb0fd965a8a421208ef`, matching `origin/main`. A temporary server plugin used the installed SDK. It did not load Matron or the concurrent implementation. Approval, generations and the controller store were fixtures. No production authorization path was tested.

## Live Ubuntu results

Ubuntu 24.04.4 LTS, Node 22.22.0, Paseo CLI, daemon, client and plugin SDK 0.19.2, Codex CLI 0.177.4. The user signed into a fresh Codex home. Workers used Paseo's built-in Codex provider and real app-server. The two failure cases used `gpt-5.4`, which this account rejected. All other live cases used the listed `gpt-6-luna` model in `auto` mode.

**12 workers, 10 opening messages, 10 Codex task starts, 0 unauthorized starts.** Six turns completed with the exact marker, two failed and two were canceled. Two revoked workers received nothing. No prompt was resent. All 12 creation receipts completed at revision 2, including both failed turns.

Each case started with zero matching IDs. The independent client saw one matching worker and zero timeline rows at binding. Each row below added one distinct worker. Agent counts include the earlier controls and scripted callers. Rows are final canonical worker timeline entries, including tool and error items. Inputs count only opening messages. Starts count Codex `task_started` records in the matching session.

| Live case in creation order | All agents | Rows | Inputs / starts | Result |
| --- | --- | ---: | ---: | --- |
| SDK, unsupported model | 13 → 14 | 3 | 1 / 1 | Failed turn. Keyed replay recovered the ID. The stored input survived the error. |
| SDK, discard create and send replies | 14 → 15 | 2 | 1 / 1 | Passed. Replay returned the planned ID. New controller found the saved message ID and exact echo. |
| MCP, complete | 16 → 17 | 2 | 1 / 1 | Passed. Independent polling found the echo before the callback. |
| MCP, unsupported model | 17 → 18 | 3 | 1 / 1 | Failed turn. Error observed in both hook and callback. |
| MCP, cancel while running | 18 → 19 | 1 | 1 / 1 | Passed. Canceled, no echo. |
| MCP, request permission to echo, then deny | 19 → 20 | 4 | 1 / 1 | Passed. One pending request, then zero. Codex recorded an aborted tool call. |
| Two simultaneous identical creates, revoke after binding | 20 → 21 | 0 | 0 / 0 | Passed. Both replies matched. Replacement controller refused the send. |
| Bind, disconnect, revoke, reconnect | 21 → 22 | 0 | 0 / 0 | Passed. Same worker. Generation 2 remained pending after acknowledging 1. |
| Discard create reply, restart daemon, replay, bind, first send | 22 → 23 | 2 | 1 / 1 | Passed. Same ID, changed title conflicted. The closed worker accepted its first task. |
| Discard SDK send reply, reload plugin, read | 23 → 24 | 2 | 1 / 1 | Passed. Same message ID, turn and marker. |
| Discard SDK send reply, disconnect, restart daemon, read | 24 → 25 | 2 | 1 / 1 | Passed. Same ID and echo after reconnect. |
| Replace controller after intent only | 25 → 26 | 2 | 1 / 1 | Passed. Fresh process reopened intent, created, bound and delivered once. |

The jump from 15 to 16 was the dedicated scripted callback caller. Final inventory matched 26 distinct IDs and 26 completed agent receipts. The live workers had 23 rows. All six SDK inputs were `user_message` rows with both `messageId` and `clientMessageId` equal to the precommitted UUID. All four MCP inputs were `agent_message` tool calls with `callId` equal to `paseo-agent-message:` plus the returned ID. Each had one marker-bearing Codex user input. All ten input turn IDs matched one local turn-start hook and one terminal hook. No page reported a gap or more rows.

## Event visibility and recovery

Origin and target were the same daemon. For MCP, the scripted caller used its own injected Paseo connection with `notifyOnFinish: true`. The real workers produced five notifications in that caller's timeline. SDK sends produced no finish callback there. The controller ignored notifications during recovery and read the target directly.

| MCP case | Local hooks after the start | Caller history | Independent worker read |
| --- | --- | --- | --- |
| Complete | `completed` | `agent_finished` | Idle, exact echo |
| Fail | `failed` | `agent_errored` | Error, unsupported model |
| Cancel | `canceled` | `agent_errored` | Idle, no echo |
| Permission | One permission hook before and after, then `canceled` | `agent_needs_permission`, then `agent_errored` | Running with one request, then idle after denial |

Polling every 500 ms for up to 16 reads found the completion echo on read 7. The first three reads showed idle with zero rows. The caller still had zero notifications at the first successful follow-up check. The permission appeared on read 12. These timings are observations. On timeout, leave the attempt unresolved.

Two signals would give wrong counts or outcomes if used alone.

- **Creation hooks repeated.** The worker recovered after the lost create reply emitted `agent.create.after` at creation and again when the first send reopened it after restart. Replay itself returned `completed`. There was one UUID, one completed receipt, one input and one start. Count distinct bound addresses.
- **Idle did not mean success.** Both canceled turns and successful turns reported `attentionReason=finished`. Immediately after restart all 25 existing agents read closed, with the earlier histories still available. Inspect the specific turn and result before advancing a mission.

## How to repeat

1. Follow the [isolated Ubuntu setup](dispatch-results.md#how-to-repeat-the-ubuntu-run). Start with an empty non-Git directory, fresh home, XDG paths, temporary directory, `CODEX_HOME` and `PASEO_HOME`, one Unix socket, relay off and plugins enabled from initialization. Check home, socket, server ID and switch. Sign in only inside the disposable Codex home. Check `codex login status` and `paseo --host "$socket" provider models codex --json`.
2. Use one temporary server plugin and the [SDK calls from the earlier trial](dispatch-results.md#how-to-repeat-the-ubuntu-run). Replace the echo worker config with `{ provider: "codex/gpt-6-luna", modeId: "auto" }`. Typecheck before install and each reload. Verify running status. Record [create, turn and permission hooks](https://paseo.sh/docs/plugins/hooks.md) by agent, turn and outcome. For callbacks only, register a silent direct provider for the caller. Have it accept notification inputs and finish without sending follow-ups.
3. Use a new controller process per step. Flush a unique key, planned UUID, exact destination, marker, approval and message UUID to a temporary file, rename and sync its directory. Check `hosts.list().self.serverId`, workspace ID and directory. Omit the creation prompt. Compare two identical creates with `Promise.all` for the race. Drop replies at the caller after the RPC finishes. Only replay identical keyed **creation**. Vary just the title to check `agent_request_key_conflict`.
4. Independently check `fetchAgents`, `fetchAgent` and `fetchAgentTimeline` on a separate socket client. Confirm provider, workspace, directory, ID and empty history. Save the verified binding separately. Reopen, check approval and empty history, and persist the send attempt before queueing once. Ask for only a random marker with no tools. For permission alone, request approval to echo the marker and deny with interruption. Cancel a separate running turn with `cancelAgent`.
5. Compare plugin `refresh()` and canonical `timeline.refetch({ limit: 100, projection: "canonical" })` with the independent reads. Match the input, ID, marker, turn and outcome. In disposable Codex session JSONL, count marker-bearing user inputs and `event_msg` records with payload type `task_started` independently. Count caller notifications separately.
6. For outage tests verify the disposable PID, worker PID, server ID, home and socket before stopping only that fixture. Reads of the lost create, lost send and bound worker all failed during connection setup while down. Revoke offline, acknowledge the older generation and restart the same home. Recheck identity before reconciliation. This was a graceful outage and caller-side reply loss. A mid-allocation crash, physical network partition and duplicate-send suppression remain unverified.

## Controls and MacBook blockers

Before sign-in, four promptless Codex workers had zero inputs and starts. A separate rejected `read-only` mode created zero workers. Seven additional Codex workers used scripted loopback model responses with seven inputs and seven starts. Two scripted callers brought the pre-login total to 13. One caller failed to record a callback and one scripted tool name was unsupported. Fresh cases with a corrected caller and tool exercised those paths. None counts as live model evidence. The [receipt controls](dispatch-results.md#receipt-controls) separately returned `PASS 2` and two revision-2 reads with one fake allocation and one changed-input conflict.

Host discovery identified a registered MacBook without a disposable designation. The isolated origin listed zero registered remote hosts before and after testing. No Mac request was sent. Remote counts are unknown.

| MacBook cases | Status and blocker |
| --- | --- |
| Destination, promptless creation, UUID, replay and concurrency | Untested. No authorized disposable registration, daemon or workspace to verify independently. |
| Binding, revocation, lost send and controller recovery | Untested. No isolated Mac Codex login or independent target timeline and session reader. |
| Completion, cancellation, failure, permission, callbacks and hooks | Untested. No disposable target or observer for comparison with the origin. |
| Disconnect, reload and reconnect | Untested. No test link or Mac runtime authorized for interruption. |

With an authorized pair, first use the origin plugin's [connected host client](https://paseo.sh/docs/plugins/reference.md#connected-hosts) and an independent Mac reader. Repeat the matrix and bounded reads. Consider a target plugin only if a measured gap requires target-local hooks or tools. Keep one authoritative store.
