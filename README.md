# Paseo Matron

Paseo Matron is a Phase 1 Paseo plugin for coordinating work across repositories and machines. The goal is to see who owns each task, what needs your decision and what can start next, even after you replace the coordinator conversation.

**Phase 1 passed on a disposable Ubuntu daemon.** The Journal, six coordinator tools and read-only dashboard ran in Paseo. The manual trial used scripted agents, simulated approvals and PR facts. See the [results and limits](docs/phase-1-results.md). The bundled Bridge code comes from a [pinned public upstream revision](docs/upstream-bridge.md). The last column describes future work.

**Phase 2 adds dispatch recovery and read-only PR checks.** Launches and merges remain manual. The installed plugin observes managed turns. Automatic dispatch still needs a trusted approval path and integrated provider verification. See the [implementation results](docs/phase-2-results.md) and [Ubuntu and Mac verification report](docs/phase-2-dispatch-results.md).

## Matron vs. Paseo Matron

Paseo Matron is aimed at people who already use Paseo and want Matron’s project coordination workflow inside it. Paseo provides conversations, agent providers, workspaces, worktrees, messaging and runtime permission prompts.

**If you already use Matron**, the plugin keeps its own project records. The current plan includes no import or synchronization of Matron projects, conversation history or approvals. Keep using Matron if you need those records, its dedicated apps or its signed approvals.

| Workflow | Matron today | Paseo Matron MVP | Later plans |
| --- | --- | --- | --- |
| Track work | Projects, missions, tasks, milestones and questions | Cross-project dashboard with owners, checks, dependencies, blockers and decisions | Accept requests from other chats and report back to the requester |
| Delegate and review | Coordinator assigns work to sessions across machines | Use Paseo tools manually to assign workers and reviewers and record outcomes | Automate assignment, review follow-up and cross-host recovery once delivery is verified |
| Resume dependent work | Journal tracks prerequisites, approvals and pending actions | Show what is blocked. Test approval and merge rules with simulated data | Verify the actual PR merge before starting dependent work. Keep launch and merge approvals separate |
| Recover after interruption | Shared Journal and session recovery procedures | A replacement coordinator can reconstruct the plan from saved records | Recheck uncertain assignments and missed updates before retrying |
| Report progress | Scheduled sweeps, briefings and weekly project stories | Dashboard and manual summaries | Linked briefings and checks for stalled work |
| Remember preferences | General memory service | Save instructions with the project | Retain standing coordinator preferences by scope |

For example, if an app migration must wait for a library PR to merge, the dashboard shows the blocker. Someone would still need to verify the merge and start the worker. The later goal is to resume automatically once the merge and required permissions are verified.

## What stays outside the current roadmap

- **Routine automation** — Scheduled daily sweeps, automatic project cleanup and mission closure, weekly stories, unread digests, merge trains and deployment windows.
- **Session and machine management** — Automatic context compaction, quota recovery, model switching, spare allowance optimization, disk alerts, machine wake-up and infrastructure repair.
- **Memory and history** — General-purpose memory, full Journal search, verified message citations and cross-device read tracking.
- **Security and collaboration** — Signed approvals, protected-machine policies, panic lock, account lockdown, contacts, sharing grants, cross-user rooms, file-transfer consent and federation between Journals.
- **Dedicated apps** — Matron’s mobile and web clients, push notifications, voice features and file viewers.

Fixture decisions carry no authority for real actions. Keep privileged actions manual.

## Local development

Use one disposable Ubuntu daemon with plugins enabled, relay disabled, an isolated home and a unique loopback address. The server requires built-in `node:sqlite`. The tested versions were Paseo 0.19.2 and Node 22.22.0. No new package dependencies were added. Local checks use the existing Paseo plugin SDK, Zod 4, TypeScript 5.9, Node 22 and React 19 declarations, React Native 0.81.5 declarations and TanStack React Query 5. See [tooling notes](docs/phase-1-results.md#local-tooling) before moving this directory.

Run `npm test` and `npm run typecheck` from this folder. For a trusted fixture, verify the home and root `pluginsEnabled` flag before installing. The following commands target only the specified test home.

```bash
paseo daemon status --home "${TRIAL_HOME:?}" --json
paseo plugin install --home "$TRIAL_HOME" "$PWD"
paseo plugin ls --home "$TRIAL_HOME" paseo-matron
```

Use the **Matron** sidebar item on that host. The dashboard is read-only. It refreshes every 15 seconds while visible and retains the last successful data on a failed read. The database lives at `$TRIAL_HOME/paseo-matron/journal.sqlite`. Do not share a home between daemons or treat separate installations as synchronized.

### Select the coordinator

As the local operator, use the exact workspace and agent IDs on that daemon. Use ownership revision `0` for the first binding. For a transfer, pass the current revision printed by the previous bind or returned in `project_list`. One binding controls every project in this Journal.

```bash
node --experimental-strip-types server/bind.ts "${TRIAL_HOME:?}" "${WORKSPACE_ID:?}" "${AGENT_ID:?}" "${REVISION:?}"
```

Open or reopen that interactive agent to receive tools. Change ownership only while coordinating the handoff. Old tool sessions lose access immediately. If the provider cannot reopen, bind a fresh agent. After code edits run `npm run typecheck`, then `paseo plugin reload --home "${TRIAL_HOME:?}" paseo-matron` and check status again.

| Tool | Use |
| --- | --- |
| `project_create` | Submit a goal with scoped instructions, source and return addresses and up to 24 missions. [Sample input](tests/fixture.mjs) |
| `project_list` | Read a page of projects with their missions. Use `offset` for more or `num` for one project and ordered activity. |
| `mission_create` | Add a follow-up with `project`, the current project `revision`, a request `key` and a `mission`. |
| `mission_get`, `mission_list` | Look up one mission by `num` or read across projects. |
| `mission_update` | Send `num`, the mission `revision`, a request `key` and a [typed change](shared/model.ts). |

Use one unique request key per change. Retry with the identical payload. Read the latest state before issuing a different change. A plan fixes its target, task and PR scope. The coordinator records reachability manually. Reserve before contacting a worker, bind the agent ID, record task receipt and attach the report. Record a separate check result with evidence. Stop and inspect the bound conversation if creation or delivery is uncertain. Only the test harness injects decisions and merge facts. A mission requiring them stays gated without those facts.

## Further reading

- [Feature comparison](docs/feature-coverage.md) covers all 12 Matron Coordinator procedures and explains how the 11 routines compare.
- [Roadmap](docs/ROADMAP.md) describes the delivery phases and how each will be tested.
- [Architecture decision](docs/reuse-decision.md) explains why the plugin reuses Matron Bridge code and keeps a separate Journal.
