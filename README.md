# Paseo Matron

Paseo Matron is a Paseo plugin for coordinating work across repositories and machines. The goal is to see who owns each task, what needs your decision and what can start next, even after you replace the coordinator conversation.

## Quick start

If the plugin is installed, open a workspace on its Paseo host. In **Command Center** (Ctrl+K on Ubuntu Web), choose **Open Matron for this workspace**. You can also open **Matron** in the sidebar for the full dashboard.

- **Local SQLite** opens the host’s local records. A new Journal starts empty. No Matron account is needed.
- **Remote Matron Journal** opens your visible projects. If the dashboard is locked, authorize it in Matron, return to the workspace and run the command again. Select a project, then a mission. You can remember either choice for this session. On return, select **Open** or **Choose another**.

### Install the trial

Use a private test daemon with plugins enabled and relay disabled. The [Web trial](docs/phase-5.3.1-verification.md) used Paseo 0.19.2 and Node 22.22.0 on Ubuntu. Set `TRIAL_HOME` to the absolute home of that running daemon. Check the home and listening address in the status output before installing.

```bash
git clone https://github.com/kasparsj/paseo-matron.git
cd paseo-matron
paseo daemon status --home "${TRIAL_HOME:?Set TRIAL_HOME to the test daemon home}" --json
```

```bash
paseo plugin install --home "$TRIAL_HOME" "$PWD"
paseo plugin ls --home "$TRIAL_HOME" paseo-matron
```

Check that the plugin is running. Open Paseo on that host and allow the plugin if prompted. Keep the checkout in place. If you already installed this checkout by path, update it and run `paseo plugin reload --home "${TRIAL_HOME:?}" paseo-matron`.

See the [dashboard usage guide](docs/usage.md) for workspace navigation and troubleshooting. [Connecting a remote Journal](#read-a-disposable-matron-journal) is optional and changes the Journal for everyone on the host.

## Project history

**Phase 1 passed on a disposable Ubuntu daemon.** The Journal, six coordinator tools and read-only dashboard ran in Paseo. The manual trial used scripted agents, simulated approvals and PR facts. See the [results and limits](docs/phase-1-results.md). The bundled Bridge code comes from a [pinned public upstream revision](docs/upstream-bridge.md).

**Phase 2.5 adds local operator decisions and explicit worker dispatch.** The dashboard shows the exact scope, PR evidence and delivery state. A trusted operator can start or recover one Ubuntu Codex worker. There is no unattended launch or merge. The [integration trial](docs/phase-2.5-results.md) used the real Codex CLI with scripted model responses. See also the [Phase 2 implementation](docs/phase-2-results.md) and [independent transport trial](docs/phase-2-dispatch-results.md).

**Phase 3 adds the [Coordinator skill](skills/paseo-matron-coordinator/SKILL.md).** It covers intake from another chat, independent review, rework, handoff and a single linked briefing. The [manual scenario](docs/phase-3-results.md) and local messaging ran separately. Operator input and PR events were simulated. An isolated human decision, live PR event, Mac dispatch and a full authenticated trial remain unverified.

## Matron vs. Paseo Matron

Paseo Matron is aimed at people who already use Paseo and want Matron’s project coordination workflow inside it. Paseo provides conversations, agent providers, workspaces, worktrees, messaging and runtime permission prompts.

**If you already use Matron**, the [connected trial](#read-a-disposable-matron-journal) reads existing projects, missions, questions and milestones in a private terminal or an authorized dashboard. Answer in Matron and refresh Paseo. The dashboard is read-only, but each approval creates a **write-capable Matron device**. Use a disposable account and revoke the device afterward. Standalone mode still uses SQLite offline. See [dashboard authorization and test limits](docs/phase-5.2-verification.md).

| Workflow | Matron today | Paseo Matron MVP | Later plans |
| --- | --- | --- | --- |
| Track work | Projects, missions, tasks, milestones and questions | Dashboard with owners, checks, dependencies and decisions. Forward requests to the operator-designated Coordinator | Verify cross-host intake and return routing |
| Delegate and review | Coordinator assigns work to sessions across machines | Start a local worker from the operator terminal. Assign reviewers and remote workers manually | Automate assignment, review follow-up and cross-host recovery once delivery is verified |
| Resume dependent work | Journal tracks prerequisites, approvals and pending actions | Check launch and merge decisions separately and verify a public GitHub PR | Resume eligible work on qualified routes |
| Recover after interruption | Shared Journal and session recovery procedures | A replacement coordinator can reconstruct the plan from saved records | Recheck uncertain assignments and missed updates before retrying |
| Report progress | Scheduled sweeps, briefings and weekly project stories | Dashboard and a linked briefing from the Coordinator | Checks for stalled work |
| Remember preferences | General memory service | Save applicable local defaults with project instructions | Verify preference handling across hosts |

For example, if an app migration must wait for a library PR to merge, the dashboard shows the blocker. A GitHub read checks the expected head and base. An operator must still authorize the launch and explicitly start the worker.

## What stays outside the current roadmap

- **Routine automation** — Scheduled daily sweeps, automatic project cleanup and mission closure, weekly stories, unread digests, merge trains and deployment windows.
- **Session and machine management** — Automatic context compaction, quota recovery, model switching, spare allowance optimization, disk alerts, machine wake-up and infrastructure repair.
- **Memory and history** — General-purpose memory, full Journal search, verified message citations and cross-device read tracking.
- **Security and collaboration** — Signed approvals, protected-machine policies, panic lock, account lockdown, contacts, sharing grants, cross-user rooms, file-transfer consent and federation between Journals.
- **Dedicated apps** — Matron’s mobile and web clients, push notifications, voice features and file viewers.

Fixture decisions carry no authority for real actions. Keep privileged actions manual.

## Local development

Use one disposable Ubuntu daemon with plugins enabled, relay disabled, an isolated home and a unique loopback address. The server requires built-in `node:sqlite`. The tested versions were Paseo 0.19.2 and Node 22.22.0. No new package dependencies were added. Local checks use the existing Paseo plugin SDK, Zod 4, TypeScript 5.9, Node 22 and React 19 declarations, React Native 0.81.5 declarations and TanStack React Query 5. See [tooling notes](docs/phase-1-results.md#local-tooling) before moving this directory.

Run `npm test` and `npm run typecheck` from this folder. For installation, follow [Install the trial](#install-the-trial).

In standalone mode, use the **Matron** sidebar item on that host. The dashboard is read-only. It refreshes every 15 seconds while visible. If a data read fails, it marks the last snapshot stale. If it cannot verify the selected backend, it hides the records. The database lives at `$TRIAL_HOME/paseo-matron/journal.sqlite`. Do not share a home between daemons or treat separate installations as synchronized.

### Read a disposable Matron Journal

Open **Matron** on the intended Paseo host or go to **Settings → Plugins → Paseo Matron → Journal**. The choice applies to everyone using that host. Anyone with Paseo's daemon management permission can change it. Use a private host and a disposable account for the trial.

1. Select **Connect remote Journal**. Enter the Journal HTTPS origin, such as `https://journal.example.com`, and your Matron account name.
2. Select **Get host pairing code**. On a Matron device with the approval key, use **Add Agent** to approve that code. Name the device so you can identify it later.
3. Paseo checks for approval automatically. Verify the origin, account name, account ID and device ID. Select **Use remote Journal**. Resolve any pending local worker attempts first.
4. Open **Matron**. On a client with Web Crypto, open the first dashboard within 15 minutes of confirmation to use the same approval. An unused reservation then expires. On other clients or an existing connection, select **Authorize with Matron** and approve the dashboard code separately.

The switch takes effect immediately. Other clients see it on their next refresh. Remote mode keeps local SQLite records intact and disables local tools, decisions, dispatch and PR watches. Answer questions in Matron.

**Dashboard access has no fixed timeout.** The dashboard uses Web Crypto and refreshes every 15 seconds while visible. You can leave the screen and return while Paseo stays loaded. The signing key stays in memory. Signing out, reloading the page, restarting the client or daemon, switching Journals or failing an access check locks the dashboard. The host keeps up to 16 approved dashboard sessions. A new approval can replace the least recently used idle session. To regain access, use **Authorize with Matron**.

**Matron grants write access to each paired device.** The plugin only reads tracker data. Keep the daemon home private and isolate it from untrusted processes and agent shells. Never paste pairing codes or credentials into chat or logs. Signing out leaves the device registered in Matron. Revoke unused dashboard devices there, including after interrupted pairing. Revoking the host device blocks everyone using that connection.

To return, select **Switch to local Journal → Use local Journal**. This forgets the host credential and restores local records. Revoke the host device separately in Matron. Reopen Coordinator sessions to restore their tools. Use `recheck` for interrupted PR checks.

#### Optional terminal commands

Use a private terminal on the host. The following commands are an alternative to the host setup above. Dashboard authorization remains separate.

Start with `status` and resolve every open attempt before switching. Pair with the exact canonical HTTPS origin or a loopback fixture at `http://127.0.0.1:PORT`. Approve the displayed code as a dedicated ordinary agent in native Matron. Check the endpoint, account name, account ID and new device ID before confirming.

```bash
node --experimental-strip-types server/connection.ts "${TRIAL_HOME:?}" status
node --experimental-strip-types server/connection.ts "$TRIAL_HOME" pair "${JOURNAL_ORIGIN:?}" "${ACCOUNT_NAME:?}"
node --experimental-strip-types server/connection.ts "$TRIAL_HOME" projects
node --experimental-strip-types server/connection.ts "$TRIAL_HOME" project "${PROJECT_ID:?}"
node --experimental-strip-types server/connection.ts "$TRIAL_HOME" mission "${MISSION_ID:?}"
```

Use the returned `pj_` and `ms_` IDs. Find the displayed record number in the same native account. Repeat the command to refresh. Unavailable optional collections appear as `null`. Access errors or outages return no records. No local tools, binding, decisions, dispatch or PR watches operate on connected records.

To return to local mode from a terminal, run the following command and revoke the host device in Matron.

```bash
node --experimental-strip-types server/connection.ts "${TRIAL_HOME:?}" standalone
```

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

Use one unique request key per Journal change. Retry it only under the same binding with the identical payload. Never repeat an external send based on a replayed receipt. Read the latest state before issuing a different change. A plan fixes its target, task and PR scope. The coordinator records reachability manually. For manual assignments, reserve before contacting a worker, bind the agent ID, record task receipt and attach the report. Record a separate check result with evidence. Stop and inspect the bound conversation if creation or delivery is uncertain. For a managed worker, use the operator flow below instead of a manual reservation. Never contact a second worker to resolve an uncertain send.

### Use the Coordinator skill

The skill lives separately from the plugin in [skills/paseo-matron-coordinator](skills/paseo-matron-coordinator/). After binding, the operator supplies the trusted host, workspace, agent and revision to requesting chats and refreshes them on transfer. Discovery is manual. Optional standing preferences are local to the Journal host. The [call guide](skills/paseo-matron-coordinator/references/manual.md) describes the records and the Node helper, which prepares JSON without sending messages or writing Journal.

Use `$paseo-matron-coordinator` to forward one request with a stable ID and verified return address, or to resume it in the bound conversation. Reconcile open attempts and previous send intents before a handoff. For managed work, the operator owns reservation and delivery. The Coordinator reads the attempt, verifies the report and arranges any required manual review. A chat reply cannot authorize launch or merge. Agents must never act as the operator.

### Review decisions and dispatch locally

Use a private terminal on the daemon host. Only the operator and trusted daemon code may control the Journal, CLI, plugin files and terminal. Both the daemon home and its `paseo-matron` directory must belong to the operator and have no group or other access. A process with the same account privileges can simulate a terminal or edit SQLite. **If agents have that access, keep privileged actions manual outside this plugin.** A terminal challenge prevents accidental piped answers. It cannot prove who is at the keyboard.

Use the mission number shown on the selected dashboard. The CLI uses the existing Paseo 0.19.2 client SDK. Review the project, mission ID, revisions, checks, exact destination and task or PR. Each decision and launch displays the current record again and asks you to type a fresh confirmation. Stop if anything differs. The decision or grant must match the reviewed mission and coordinator. If approval changes during dispatch, review the saved attempt again. Reapproval alone cannot resume it.

```bash
node --experimental-strip-types server/operator.ts "${TRIAL_HOME:?}" "${MISSION_NUM:?}" review
```

Replace `review` with one action at a time.

| Action | Effect |
| --- | --- |
| `approve worker`, `deny worker`, `revoke worker` | Record a decision for this plan, role, host, workspace, runtime and task. Use `reviewer` for the separate manual review role. |
| `approve merge`, `deny merge`, `revoke merge` | Record a separate decision for repository, number, head and base. This never performs a merge. |
| `recheck` | Invalidate the previous result and read the public PR from GitHub. Recheck after a missed signal, outage or reload. |
| `dispatch` | Reserve and advance one explicitly approved local worker. Only Ubuntu, Paseo 0.19.2, `codex/gpt-6-luna` in `auto` mode and the default plugin ID are supported here. Use an explicit loopback listener or private local socket. |
| `recover` | Inspect the existing managed attempt. This cannot create a worker or send a task. |
| `resume` | Advance the same reviewed attempt if eligible. After send intent it can only inspect delivery. |

After a lost reply, run `review` first. Use `recover` for a managed attempt and check the exact worker and timeline before considering `resume`. A missing receipt is ambiguous. Revocation stops future authorized steps but cannot recall a committed send. A completed turn still needs a report and checks.

The plugin listens for matching checkout and workspace PR signals after the first dashboard read, agent open or successful operator RPC. Only a scoped merge approval enables these background reads. Signals can be missed. GitHub reads are anonymous and limited to the recorded public PR. A notification never supplies merge evidence or starts work. See the [trust boundary and trial limits](docs/phase-2.5-results.md).

## Further reading

- [Feature comparison](docs/feature-coverage.md) covers all 12 Matron Coordinator procedures and explains how the 11 routines compare.
- [Roadmap](docs/ROADMAP.md) describes the delivery phases and how each will be tested.
- [Architecture decision](docs/reuse-decision.md) explains why the plugin reuses Matron Bridge code and keeps a separate Journal.
