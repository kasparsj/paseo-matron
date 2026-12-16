# Paseo Matron

Paseo Matron is a Phase 1 Paseo plugin for coordinating work across repositories and machines. The goal is to see who owns each task, what needs your decision and what can start next, even after you replace the coordinator conversation.

**Phase 1 passed on a disposable Ubuntu daemon.** The Journal, six coordinator tools and read-only dashboard ran in Paseo. The manual trial used scripted agents, simulated approvals and PR facts. This repository currently contains the project overview only. Plugin source and installation instructions are pending the switch to a pinned public Matron Bridge revision. The last column describes future work.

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
