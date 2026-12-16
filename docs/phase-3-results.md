# Phase 3 Coordinator trial

16 December 2026 · [Workflow](implementation-workflow.md#phase-3--coordinator-skill-and-end-to-end-acceptance) · [Coordinator skill](../skills/paseo-matron-coordinator/SKILL.md) · [Regression tests](../tests/coordinator.test.mjs)

**The manual roadmap scenario passed in disposable fixtures.** We tested the Journal workflow and local Paseo messaging separately. The [operator trial](phase-2.5-results.md) used scripted model replies and simulated operator input. No live model ran the whole workflow. No external recipient, real approval, merge or Mac worker was involved.

## Using the skill

Use the skill directory separately from the plugin package. The [call guide](../skills/paseo-matron-coordinator/references/manual.md) covers both sending and receiving. The operator supplies the current coordinator address and revision after binding. The skill uses a private routing record and optional private standing preferences. These are local conventions. No files were installed into user configuration.

The [Node helper](../skills/paseo-matron-coordinator/scripts/prepare.mjs) takes JSON on standard input. It checks a route, prepares a project or identifies an existing one, and prepares a Journal change before a manual task, decision question or final reply. It has no transport or database client. The coordinator verifies the live route before manual messages. For managed work, the operator alone reserves and sends through explicit dispatch. The Coordinator reads the attempt, waits for verified delivery and completion, then records actual evidence. Journal checks the authenticated owner, revisions, reservations, dependencies, independent review and decision gates.

## What ran

### Roadmap scenario through the six tools

The [roadmap request](ROADMAP.md#what-the-user-should-experience) ran through a scripted mailbox, actual agent tool schemas and handlers, and temporary SQLite homes. The test drove the [manual workflow](manual-trial.md) with two connections. The mailbox, callbacks, people, changes, PR and evidence URLs were fixtures. The synthetic PR kept a fixed head through rework. A real head change would require replanning.

| Step | Observed result |
| --- | --- |
| Intake | One queued request from a different conversation produced one project and three initial missions. The saved instructions included the Journal and exact source workspace defaults. Other hosts and workspaces were excluded. Replay after transfer resumed the same project. Changed input, partial pages and mixed ownership stopped intake. |
| Work and review | Library and docs received separate assignments. Docs passed during library review. The author's report could not pass the review check. A failed empty-key check required rework. The same author received the finding and the same independent reviewer inspected the fix. Five task prompts covered two library attempts, two reviews and one docs assignment. |
| Handoff | A new connection bound the replacement at revision 2 during the second review. The old open tool session lost write access. The replacement recovered the requester, instructions, worker, reviewer, docs status and active review from Journal. The server refused another reservation and a repeated report. |
| Decisions | The requester received a simulated question for the exact library PR. Migration stayed blocked before consent, after merge approval alone, after unmerged closure and after a matching merge without launch approval. The separate launch question named the worker role and target. Only matching fixture facts made migration ready in trial mode. The normal Journal still showed it blocked on the same rows. Zero migration attempts. |
| Return | One final message linked the worker and reviewer conversations, PR and check evidence, with the fixture merge commit and manual Mac step. Replay could not prepare another final. Acknowledging an older generation retained the newer change. |
| Interrupted delivery | A separate test committed task intent without a send, changed owners and found the existing intent. Uncertain delivery held the assignment. Two final intents prepared from one snapshot contended on the same mission revision. Only one write succeeded. |

An independent agent used the skill with another disposable tool fixture. It recovered a project by UUID under the replacement, processed the simulated review and prepared one merge question while migration remained blocked. It also reproduced the late-PR limitation. A follow-up test confirmed that an exact PR verification mission can be added after intake and can gate migration without changing the original mission.

### Local Paseo transport

On a disposable Ubuntu Paseo 0.19.2 daemon, four scripted agents used a private Unix socket, an empty workspace, a separate home and relay off. The test installed only a temporary echo provider plugin. The first startup triggered a background speech model download. The fixture was stopped and voice and dictation disabled for the trial. No host registrations changed.

| Actual agent-scoped queued message | Matching timeline items | Matching provider inputs |
| --- | ---: | ---: |
| Requester to first coordinator, roadmap request | 1 | 1 |
| First coordinator to worker, harmless task | 1 | 1 |
| Replacement to requester, linked briefing | 1 | 1 |

Each returned `messageId` matched the recipient's `paseo-agent-message:` call ID suffix and provider input. The supplied sender ID matched. `get_agent_status.snapshot` supplied workspace identity missing from `list_agents`. The installed protocol helper round-tripped the worker conversation link. The timeline preserved the Markdown link. Opening it in a client was untested.

The assignment used `notifyOnFinish: true` and produced one matching `agent_finished` callback in the assigning chat. The request and return used explicit reporting with notifications off. There was no observed stall requiring a heartbeat. No timer or schedule was created. A transfer still requires inspecting bound activity and arranging a manual wake if the old chat owns an outstanding callback. Automatic callback transfer was untested.

## Checks and commands

- The initial manual scenario passed five Coordinator tests. With Phase 3 alone on the Phase 2 baseline, typecheck and all 59 tests passed.
- The initial combined run exposed a test double that assumed a single RPC. The [corrected test](../tests/tools.test.mjs) checks both handlers, rejection of a forged operator grant and exactly six agent tools. All 64 tests then passed together.
- After integration review, `npm run typecheck`, all 67 tests in `npm test` and `python3 ~/.codex/skills/.system/skill-creator/scripts/quick_validate.py skills/paseo-matron-coordinator` passed. Additional coverage separates worker and reviewer questions, ignores fixture decisions in the live Journal and rejects manual task preparation or another reservation for a managed worker.
- In an independent simulation, a replacement Coordinator held migration while PR verification was pending and an existing send was uncertain after revocation. It requested operator recovery and identified the independent reviewer decision for documentation. No live action was taken.
- For the separate transport smoke test, followed the [isolated daemon procedure](dispatch-results.md#how-to-repeat-the-ubuntu-run). Used `paseo plugin init`, a provider typecheck, `paseo daemon run`, `daemon status`, `plugin install` and `plugin ls` with the disposable home. Used `paseo --host "$socket"` for `workspace create`, four `run` calls with the scripted provider, local driver triggers via `send`, and `logs --tail 30 --json` per agent. A temporary driver compared receipts, inputs, timelines and callbacks. After verifying the home, server, socket and processes, stopped only that fixture with `paseo daemon stop --home "$PASEO_HOME"`. The fixture processes and socket disappeared and the temporary directory was removed. The driver was disposable. The repository tests require no daemon.

## Remaining limits

- **Discovery and preferences.** Unbound chats cannot query the active binding or its revision through a coordinator lookup tool. An operator must distribute and refresh the trusted address. Status proves only that the conversation exists. No standing preference service exists. The helper snapshots applicable defaults into project instructions. Remote sender identity and return routing remain unverified.
- **Delivery across owners.** Journal receipts include the owner and revision. The skill uses an intake marker and history to reconcile across owners. There is no global intake uniqueness guarantee, atomic Journal plus Paseo send, server-enforced message deduplication or final delivery receipt. The former owner loses Journal access but ordinary Paseo sends are separate. Serialize handoffs. Inspect an ambiguous send and leave it unresolved until verified.
- **Plan changes.** The six tools cannot attach a late PR or change a pinned head, target or dependency. Stage verification when a PR is initially unknown. A changed pinned scope needs operator replanning.
- **Authorization and continuation.** The six agent tools cannot record trusted decisions or refresh PR observations. Ask the operator to review the scope, decide, recheck or explicitly advance eligible work. Callbacks cannot establish consent, merge, delivery or success. An isolated human decision, live PR events, authenticated end-to-end operation, cross-host recovery and the Mac route remain unverified.
