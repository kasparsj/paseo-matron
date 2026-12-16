# Phase 4 acceptance

16 December 2026 · Ubuntu 24.04.4 LTS · `main` at `6da7616024b1e8e8cb4974b3a8eac0851f5f491c`

**Authenticated acceptance remains open.** One real Paseo requester loaded the Coordinator skill with the plugin running. Codex started the turn and returned HTTP 401 before inference. No request reached a Coordinator. A separate scripted run produced one linked briefing. The live requester received zero.

The [manual trial](manual-trial.md) and [operator guide](../README.md#review-decisions-and-dispatch-locally) supply the checks below. The pinned checkout defined phases 1–3, so 4A–4G group the requested checks in execution order.

## Results by step

| Step | Live evidence or blocker | Separate test evidence |
| --- | --- | --- |
| 4A. Prepare the trial | Clean checkout matched `origin/main`. Node 22.22.0, Paseo 0.19.2 and Codex CLI 0.177.4. Plugin install and reload both reported `running`. The dashboard RPC returned zero projects and rejected an extra input field. | `npm run typecheck` passed before install and again before reload. `npm test` passed all 67 tests with zero skips. |
| 4B. Request and decompose | Submitted one request in a new test chat to trim keys, reject empty results, test and document the function, require independent review and hold app migration for the library merge and launch consent. The fresh login was absent. There was also no operator binding or trusted routing record, so forwarding was explicitly held. | A queued fixture request produced one project with library, docs and migration missions. Replaying intake under the replacement resumed the same project. |
| 4C. Assign, review and rework | No authenticated intake, authorized worker or reviewer. No library change or review was performed. | The author's report could not pass independent review. Docs passed separately. The reviewer failed the empty-key check. The same author received the finding and the same reviewer passed the recheck. |
| 4D. Transfer and recover | No operator could transfer a live project. After a reload and a controlled daemon outage, the same requester, input and turn were present once. This checks persistence of a failed turn only. | During the second review a new connection took ownership at revision 2. The former session's write failed. The replacement recovered the requester, instructions, assignments, docs result and outstanding review. Another reservation and duplicate report failed. Lost create and send replies in a separate dispatch test left one worker and one send. |
| 4E. Operator decisions | The test account was accessible to agent shells. No isolated human operator was available. No live binding, approval, denial, grant, dispatch, recovery action or terminal challenge was attempted. | Tests separated worker, reviewer and merge decisions. Denial, revocation, stale scope and reapproval during a paused dispatch prevented starts. A pending send intent blocked another send. |
| 4F. Verify the merge and hold migration | The public PR control below passed. There was no scoped operator decision or live PR event. The private daemon listed zero remote registrations before and after the trial. No verified disposable Mac workspace, login or independent reader was available. Zero Mac requests were sent. | Approval alone, unmerged closure, wrong repository, changed head and denied launch held migration. Matching fixture facts made one migration eligible. A separate replay test kept one reservation and one observation. |
| 4G. Return once | No project, verified return route or live briefing. Delivery and opening links in a client remain unverified. | One scripted final linked the worker, reviewer, PR and evidence. Preparing a second final failed. Acknowledging an older generation retained the newer change. |

## Independent counts

**Installed run.** A separate SDK client read the agent inventory and complete canonical timeline. The disposable Codex session log contained the exact request, the skill body and one `task_started`. The unbound requester had none of the six Journal tools. Read-only SQLite counts agreed with the empty dashboard.

| Observation | Before reload | After reload | After restart |
| --- | ---: | ---: | ---: |
| Requester conversations / matching user inputs | 1 / 1 | 1 / 1 | 1 / 1 |
| Agent-to-agent inputs / linked returns | 0 / 0 | 0 / 0 | 0 / 0 |
| Journal projects / missions / bindings | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |

The same message and turn IDs survived both operations. Codex still had one session and one task start after restart. The requester changed from `error` to `closed` while the timeline retained the 401. A closed conversation or a task start alone cannot establish completion.

**Scripted run.** Repeated the [Coordinator scenario](../tests/coordinator.test.mjs) with an in-memory observer counting queued mailbox entries. At the final enqueue, a second read-only SQLite connection counted attempts and intent keys. Each task matched exactly one attempt ID and recipient. No test source changed.

| Source | Count |
| --- | --- |
| Scripted mailbox | 9 messages comprising 1 request, 5 tasks, 2 decision questions and 1 linked final |
| Journal history | 5 task intents, 1 merge question, 1 launch question and 1 final intent |
| Journal attempts | 4 library attempts, 1 docs attempt and 0 migration attempts. Five receipts across 3 distinct assignees. |

The fixture supplied the plan, reports, decisions, PR facts and links. Its mailbox records enqueueing only. The [dispatch](../tests/dispatch.test.mjs), [operator](../tests/operator.test.mjs) and [migration](../tests/trial.test.mjs) controls used separate fixtures. Their counts are excluded from both runs above.

## Read-only GitHub control

Called [`readPullRequest`](../server/pull-request.ts) directly for [Matron Bridge PR 225](https://github.com/Matronhq/matron-bridge/pull/225). An independent anonymous GitHub API GET confirmed head `e99ff6cc3ae10f3e941923b856cd8a8beabfb938`, base `master`, closed and merged, with merge commit `67b6d30ae9f9579e803dbca86a9ef9d4f4221cf3`. All three reader calls returned HTTP 200. Exact scope yielded `merged` and verified. Changing only the expected head or only the base yielded `unknown` and unverified. This unrelated PR supplied no authority for the fixture app.

## Reproduction and follow-up

1. Follow the [isolated Ubuntu setup](dispatch-results.md#how-to-repeat-the-ubuntu-run). Start with an empty environment, private HOME, XDG, temporary, Codex and Paseo directories, a unique Unix socket, relay off, voice and dictation disabled and plugins enabled at initialization. Verify the home, socket, daemon identity and root switch. Install the checkout by path. Place the [skill directory](../skills/paseo-matron-coordinator/) under the temporary home's `.agents/skills` separately. Create four local workspaces from empty Git repositories for the requester, library, docs and app.
2. Check `codex login status` in that environment. With no profiles, provider discovery still listed `codex/gpt-6-luna` and `auto` even though login reported `Not logged in`. Starting the requester with `paseo --host "$SOCK" run --no-wait --workspace "$REQUESTER_WORKSPACE" --provider codex/gpt-6-luna --mode auto "$REQUEST"` returned an agent ID. The timeline showed `401 Unauthorized` and missing authentication. Inspect the original input before any retry. No prompt was resent.
3. For the next live run, have a human sign in directly in a fresh disposable Codex home. Use a trusted operator environment that excludes agent shells from the terminal, Journal and daemon files. The operator must [bind the Coordinator](../README.md#select-the-coordinator), distribute its current address, transfer ownership mid-review and refresh the route. Reconcile outstanding callbacks with the assigned conversations before continuing. Use the [call guide](../skills/paseo-matron-coordinator/references/manual.md) for intent and receipt checks. The operator reviews each scope and chooses any explicit dispatch or recovery action.
4. Repeat the counts across the authenticated handoff and verify one receipt in the originating chat. Check a matching PR signal separately when available. Keep migration on hold until the actual dependency, decisions and disposable Mac route can be verified.

Only the fixture daemon was stopped and restarted. Its socket became unreachable while down. The first status read during startup lacked a connected identity, so checks resumed only after the original server identity and socket matched. The final stop removed both fixture processes and the socket. Temporary files were removed. No credentials were copied, active registrations changed, external messages sent, PRs published or merges performed.
