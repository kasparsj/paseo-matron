# Phase 5.3.2 private workspace shortcuts

**Ubuntu Web met the return criterion.** The [command-only trial](phase-5.3.1-verification.md) required two selections on each visit. After saving two different missions under one project, each workspace returned to its own mission with one **Open**, no search and no new approval. The [usage guide](usage.md#remember-a-destination-for-this-session) describes the optional choices and their lifetime.

## What was verified

- The [Web test](../tests/connected/web.mjs) used two workspaces at the same path. Each Open made fresh signed reads of the projects list, the original project ID and the intended mission ID. The first viewer used one pairing start, approval and claim through both returns. Archiving removed the observed workspace and its pair. Restoring the same ID required a new command and a fresh selection.
- An independent Chrome profile opened the copied URL before and after Open. It saw enrollment, then its own ordinary projects after separate approval on the same account. Its sidebar matched. Fresh commands showed no inherited shortcut. Revoking that viewer during a read locked it while the first viewer retained access. A separate run covered host revocation and reload.
- A [test-only adapter](../tests/connected/mounted.tsx) kept the actual dashboard mounted in a temporary plugin copy. It delivered new command parameters using live workspace snapshots. Two Git worktrees and another repository with the same project name exercised project suggestions, explicit pairs, rename, cancel, replace and independent forget controls. Replacing a command during refresh, including a repeat for the same workspace, hid stale detail. Replaying a spent lookup showed the global list.
- The mounted trial used a 61-second browser clock shift during enrollment. [Offline tests](../tests/workspace.test.mjs) checked the exact lookup deadline. A closed mission retained its label. A move during the project read and a merge during the projects read returned to selection. Failed final workspace checks during Replace and Open preserved the old choice and explained how to retry.
- The Web trial held reads during sign-out, a switch to Local and a browser disconnect. The disconnect test closed the socket while Chrome was offline. This does not establish how quickly a silent outage is detected. [Handler tests](../tests/connected/approval.test.mjs) covered expiry, logout, device replacement and revocation.
- A separate [native fixture client](../tests/connected/fixture.mjs) replied to a pending question. The thread recorded the user as author and stayed open awaiting the agent. One dashboard refresh removed the pending question. [Both SDK viewers](../tests/connected/installed.mjs) saw the same mission and milestones without the reply body.
- Outside scripted fixture changes, the row audit detected no tracker writes, spawn requests or Coordinator changes. There were zero Paseo agents before and after the same-path trial. Browser sockets showed no workspace metadata updates or worker creation. SDK metadata matched. Standalone SQLite matched byte for byte and the Local command added zero Journal requests.
- Only a random lookup appeared in command parameters. The tested URLs, history state, browser storage, console and recent plugin logs disclosed no tested association markers or credentials. Other host caches were outside the check.

## Local review

The input was the first change in the shared checkout’s `docs/phase-5.3-plan.md`, SHA-256 `f5e2202d8c3b91fea0be0cc14164dfdc41f9ebb48f93be27e0ded8d684e9d073`, under the [approval contract](phase-5.2-contract.md). The base was merged main `1287272ee03d50df205bf48013701a201fe124ca`. The two executors split session ownership and dashboard work. The lead integrated and ran the trials.

Both independent reviewers examined the 12-file change at `067e4e010ce110bd93e07e8b7f228daf8c44dc4b`. Each reported one medium finding.

| Reviewer | Initial finding | Repair review |
| --- | --- | --- |
| `/root/review` | Failed workspace refresh silently canceled the action. | **APPROVE** after a scoped retry message and regression coverage. |
| `/root/architecture` | The other viewer’s logout could satisfy the held-read test. | **CLEAR** after arming a new check for the correct page during the hold. |

The same reviewers checked the two-file repair at `4f6f47b154dbc2fe23ceeb778494efd93ebc4f5c`. Both snapshots were clean commits. The final implementation diff adds 983 lines and removes 145 across 12 files. Neither reviewer reported any outstanding findings. `omx quality-gates list --stage code-review --json` returned no additional gates. The combined local recommendation is **APPROVE**. This record sits outside the reviewed implementation.

## Repeat on Ubuntu

Use the [isolated environment](phase-5.2-verification.md#repeat-on-ubuntu) with Node 22.22.0, installed Paseo 0.19.2, Chrome 149.0.7827.200 and public Journal `e407d2d0f0d8b77823520d0ef4d4fa6c7e6200e3`. Set `PLAYWRIGHT_MODULE` to the existing Playwright ESM entry. All accounts, approvals, daemons and homes were disposable. The repaired candidate passed 131 tests with no skips.

| Check on the repaired candidate | Result |
| --- | --- |
| `npm run typecheck` | Passed |
| `npm test` | 91 passed |
| `node --experimental-strip-types --test tests/connected/*.test.mjs` | 34 passed |
| `node --experimental-strip-types --test tests/connected/installed.mjs` | 2 passed |
| `node --experimental-strip-types --test tests/connected/web.mjs` | 4 passed |
| `git diff --check`, including the full range and new files | Passed |

## MacBook acceptance remains open

Record the app, plugin and daemon builds on disposable accounts. Confirm fresh access with one approval, invoke the workspace command, save both levels and switch between two worktrees. Compare the original mission IDs after one Open each. Check a native reply and refresh, a second client’s isolation, the unfiltered sidebar and locking after reload. The earlier MacBook check established initial dashboard access only.
