# Coordinator calls and recovery

The six Journal tools are `project_create`, `project_list`, `mission_create`, `mission_get`, `mission_list` and `mission_update`. Use native Paseo tools separately for routing, inspection and authorized manual messages.

Run `node scripts/prepare.mjs` from the skill folder with one JSON object on standard input. Use structured tool results, unwrapped from `structuredContent`. Keep inputs private and pass them as data. On error refresh the relevant facts. Never use a helper output as authorization.

## Find the coordinator

Use the operator's current binding record. A local convention for chats with read access to a trusted routing file is `~/.config/paseo-matron/coordinator.json`. The operator supplies or replaces this file after binding. Use an explicitly designated trusted location if different. Here is a sample record.

```json
{"serverId":"ubuntu","workspaceId":"lab","agentId":"coordinator","revision":1}
```

This is the helper's `owner` input. It is a routing hint. Only the server checks ownership. Do not discover authority by title, label, workspace metadata or a path sent by another agent. If the record is unavailable or may be stale, obtain the current address from the operator before forwarding details.

1. Call `list_hosts`. Match `self.serverId` or one enabled online host. Omit `serverId` for self on Paseo calls. Keep it in every stored address. Use `list_workspaces` on that host and match the exact workspace. Check `get_agent_status` with that host and agent ID.
2. Give the helper `action: "route"`, `owner`, `directory` from `list_hosts` and `snapshot` from that status. Use its destination fields in `send_agent_prompt`. Recheck the pin before sending. A missing, archived, mismatched or unavailable recipient requires operator attention.
3. Identify your own agent from trusted session context or the operator. Verify its workspace the same way. Use a fresh UUID once per request. Queue the following shape as JSON in `prompt` with `activeTurnBehavior: "queue"` and `notifyOnFinish: false`. Use this skill by name in the accompanying request. Read the returned guidance and save any `messageId`. Do not interrupt a busy recipient.

```json
{
  "key":"b5bc2294-3c36-4c72-819e-4e433630a2b3",
  "source":{"serverId":"ubuntu","workspaceId":"origin","agentId":"requester"},
  "returnTo":{"serverId":"ubuntu","workspaceId":"origin","agentId":"requester"},
  "goal":"Update the library and docs, then migrate the app after the library PR merges.",
  "instructions":"Require independent review. Ask before merging. Return the evidence here."
}
```

Include relevant links, scope and prior decisions in `instructions`. For this return-to-origin workflow both addresses must match. In the receiving chat check the Paseo-supplied source agent ID, message ID and route, then verify the exact agent and workspace on that host. A source agent ID alone cannot authenticate a remote host. If the trusted context cannot establish the route, stop for operator verification. For direct intake use the current authorized conversation and reply in place.

## Prepare intake

Read `project_list({})`, then use `offset` equal to the number read until you have `total` distinct projects. Restart on a changed total, mixed ownership or incomplete result. Pass `action: "intake"`, `owner`, combined `projects`, `total`, the exact `request` and optional `preferences` to the helper.

Standing preferences belong to the operator on the Journal host. Use a private, operator-maintained JSON array such as `~/.config/paseo-matron/preferences.json` there. Use an empty array when none are configured. Never import a requester's file. Save only explicitly standing preferences at the requested scope.

```json
[
  {"text":"Include remaining risks in briefings."},
  {"serverId":"ubuntu","workspaceId":"origin","text":"Link the API docs."}
]
```

The first scope applies to this Journal. The second matches the exact source host and workspace. Prefer the narrower default, then the explicit request over defaults. No preference supplies consent, relaxes a constraint or redirects a reply. Changes apply to new requests. Recover an existing project's snapshot from `instructions`. Keep later project-specific clarifications with the affected mission's questions, next step and evidence. Escalate changes to fixed scope.

- On `resume`, read `project_list({num})` for that number. Compare the saved intent before continuing. On a conflict, stop. A key replay is scoped to the current owner, so never rely on it across transfers.
- On `create`, preserve those fields including the first line of `instructions`. Add `title` and `missions` and call `project_create` once. The marker covers the request independently of defaults and owner. Keep a single coordinator processing intake serially. Retry Journal calls only with identical input under the same binding, then refresh. For a follow-up use `mission_create({project, revision, key, mission})` with the project number and current project revision.

Use up to 24 initial missions. Each needs `key`, `title`, `reachable`, `next`, `target: {serverId, workspaceId, runtime, task}` and named `checks: [{key, title}]`. Use unique lowercase slugs up to 40 characters for mission and check keys. Use `questions`, `reviewRequired`, `launchRequired` and `depends_on` explicitly when needed. A question alone does not block a reservation. Hold unresolved work and record a `blocker`. For a dependency use `{outcome, gate:"task_done", check}` or `{outcome, gate:"pr_merged"}`. The outcome is a mission key. A merge dependency requires that mission's `pr: {repository, number, head, base}` with the full commit hash. Include an explicit review check for each required review.

### When the PR is unknown

The server cannot add a PR to an existing mission or retarget a dependency. Plan implementation and docs now. Reserve a distinct final verification step for the actual PR. When its head is known, use `mission_create` to add that verification mission with the exact `pr`, independent review and `task_done` edges to the required implementation checks. Ask the original worker for evidence on that head, without repeating implementation. Add migration against **that verification mission** via `pr_merged` using the refreshed project revision. Inspect existing mission keys before each follow-up. If a pinned head changes, keep the old gate blocked and escalate for explicit replanning.

## Transfer and recover

Pause outbound work and reconcile in-flight sends before transfer. The local operator alone runs the published `server/bind.ts` from the plugin checkout with the absolute daemon home, new workspace and agent IDs and current ownership revision (zero initially). This changes **all** projects. Have the operator refresh the routing record with the returned binding, then open or reopen the new foreground interactive session. Old owners must stop even if Paseo messaging still works.

Read all pages, then `project_list({num})` for each affected project with ordered `activity`. Verify `coordinator` including revision. Use `mission_list({})` for a cross-project scan and `mission_get({num})` for current detail. Recover source, return address, instructions, checks, attempts, roles, evidence, decisions, dependencies, pending questions and next actions. Inspect unresolved sends even if the latest `next` changed. Callbacks may still go to the previous owner. Reconcile with the bound conversations. If a turn is still running, agree with the operator how to notify the replacement on completion before leaving the handoff. If Journal cannot be read, mark status stale and defer writes and sends.

## Operator-controlled work

The operator alone uses `server/operator.ts` in a private terminal on the daemon host. Keep agent shells away from that account, its Journal and credentials. If isolation is missing, keep privileged actions outside the plugin. Never obtain a grant, call `operator.execute`, simulate terminal input, write SQLite or bind yourself.

- Identify the mission by project, number, ID and plan revision. Ask the operator to `review` the exact scope. The operator can approve, deny or revoke `worker`, `reviewer` or `merge` separately. Read back the latest matching `source: "operator"` decision for this plan and scope. A denial or revocation blocks further action in that scope. It cannot recall a committed send. A fresh approval alone never starts work.
- For an agreed managed worker, set `launchRequired: true` at intake and record the path in `next`. Only local Ubuntu, Paseo 0.19.2, the default plugin and `codex/gpt-6-luna` in `auto` mode qualify. The operator must approve the worker even for an existing plan with an optional manual gate, then explicitly choose `dispatch`. That action owns the reservation, creation, binding and opening task. Do not prepare a task intent or contact the worker yourself.
- After an interruption or if the latest attempt has `dispatch`, inspect its ID, expected and bound worker, creation, message ID, delivery and turn outcome. Ask the operator for `review` and `recover` on that attempt. Recovery only inspects. The operator may choose `resume` for eligible unsent work after review. Once a message ID is recorded, resume can only inspect. Hold uncertain, missing, failed or canceled outcomes for the operator. Do not declare a manual failure, receipt or replacement.
- For managed work, wait for `delivery: "received"` and `dispatch.outcome: "completed"` plus the actual report. Record `{kind:"report",id,evidence}` against that attempt and verify checks as below. A completed turn alone proves no acceptance criterion. A separate reviewer may be reserved manually after the report. If rework changes the approved task, escalate for replanning.
- Ask the operator to `recheck` the mission holding the PR before relying on stale or missing evidence, after reload or on a missed signal. Matching notifications can trigger GitHub reads after merge approval. Only a current matching GitHub observation with a verified merge commit, exact operator merge approval and passed checks satisfies the merge dependency. Wait while `checkingPr` is set or `mergeVerified` is false. A recheck never grants approval or starts a worker. Merging stays outside this workflow.

## Delegate manually

Use this path only when explicitly authorized for manual work. Never use it to bypass a decision or take over a managed assignment. Recheck the binding, role, gates and attempt before each external action.

Use `mission_update({num,revision,key,change})` with current **mission** revision and a fresh request key per change. Read fresh state after a stale write, replay or callback. Never replay a Paseo side effect because a Journal receipt succeeded.

1. Confirm the exact task, runtime, target workspace and availability. On the calling host read all `list_profiles` notes before choosing a launch. Materialize the matching provider/model and supported settings in `create_agent`. If none fit, disclose the fallback and use `list_providers`, `list_models` and `inspect_provider` as needed. Verify remote capabilities separately. Never silently change host or runtime. Update `{kind:"reachability",reachable}` only from current evidence.
2. Submit `{kind:"reserve",role:"worker"}` or role `reviewer`. If refused, read the reasons and stop that assignment. Save the returned attempt ID. Any open or uncertain attempt rules out another reservation. Never manually take over an attempt with `dispatch`.
3. Reuse the expected agent on rework or recheck. For a new authorized agent use the exact workspace and host, title, provider/model, settings and a readiness-only `initialPrompt` such as “Reply ready for attempt <id>. Do no work.” Verify the returned address, runtime and readiness. Submit `{kind:"bind",id,agentId}`. Do not repeat creation after a missing response.
4. Prepare a **task intent** as below. Queue one prompt to the bound agent with `notifyOnFinish: true`. Include project, mission and attempt IDs, role, task and limits, current finding if any, checks and requested evidence. Reviewers inspect the same revision without editing. Record any Paseo message ID with `{kind:"next",next}`. Wait for the callback.
5. Confirm the specific task was received by the bound agent before `{kind:"receipt",id}`. Record `{kind:"report",id,evidence}` only with actual results. Use `evidence: {summary,link}` with a verified HTTP(S) link. For each named check submit `{kind:"check",id,check,result,evidence}` using the latest report ID and `passed` or `failed`. If review is required use the reviewer's report ID. Mark tasks and milestones separately with their title and `done` flag. Keep missing evidence open.

### Before each outbound task, decision question or final reply

Read a fresh `project_list({num})`. Pass `action: "intent"`, `owner`, the returned `project` and full `activity`, the relevant mission `num` and `kind` (`task`, `merge`, `launch` or `final`) to the helper. For `launch`, include `role` (`worker` or, after the worker report, `reviewer`). Use the first mission for a project-wide final. Check `to` against the verified destination. Submit the returned `update` unchanged via `mission_update`. It records the send intent in ordered history. Only the caller with a fresh, successful write may proceed once. Refresh ownership, gates, destination and attempt immediately before sending. If anything changed, the reply was lost or an intent already exists, inspect it instead of sending. Preserve the actual next step and message ID in a subsequent `next` change. For an empty project resolve intake manually before using this sequence.

## Follow-up and decisions

- On error, permission request, delayed callback or transfer, inspect `get_agent_status` and `get_agent_activity` on the bound host. Match the exact task and turn. If curated history is insufficient, ask the operator to inspect the timeline. For manual assignments only, before confirmed receipt use `{kind:"uncertain",id}` for ambiguous creation or delivery. Use `failed` only for confirmed failure before receipt. After receipt record a blocker and escalate. Never resend on timeout, switch providers, answer a permission prompt or infer success from idle.
- Preserve other open questions when replacing `{kind:"questions",questions}`. Use `{kind:"blocker",blocker}` for a concrete hold and clear only that hold with `null` after verification. Record the responsible party and next observable event in `next`.
- For a pending decision, queue a question to the verified requester with the decision intent and `notifyOnFinish: false`. Separate merge (repository, PR number, exact head and base) from launch (role, server, workspace, runtime and task). Include plan revision, evidence and what remains blocked. Never treat a chat reply or runtime permission as Journal consent. Escalate denial, revocation or changed scope without repeating the ask.
- Direct the requester to the [operator steps](#operator-controlled-work). Check the separate launch scope and target availability even after a merge. Never forge observations, call test hooks or work around a rejected reservation.
- After handling a project snapshot, acknowledge only its inspected generation through a current mission with `{kind:"ack",generation}`, using the snapshot's `pending`. Reread if `pending > acknowledged`. Record unresolved next steps before waiting. Stop when caught up or blocked on external input. No polling loop.

## Brief the requester

Read the latest project and inspect the evidence. Give the project and mission numbers, outcome per mission, owner and reviewer, checked revision, links to results and PR, decisions, remaining risks and who acts next. Use verified conversation links of the form `paseo://h/<encoded-serverId>/agent/<encoded-agentId>` with each ID URL-encoded separately. Use the Matron dashboard and mission numbers where no mission URL exists. Never invent links. Distinguish readiness from execution.

Use the final intent and queue one reply to `returnTo` with `notifyOnFinish: false` or reply directly in the originating chat. Record acceptance separately from confirmed receipt. On an uncertain return, have the operator reconcile the original reference. Never issue another final on replay.
