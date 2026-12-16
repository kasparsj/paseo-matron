# Phase 5.3.1 workspace command trial

The command opens the existing read-only dashboard. It shows the signed viewer the current Paseo host, project, workspace and last eight characters of the workspace ID. Every return starts at the projects list. **The manual baseline was two selections per mission visit**. The tester chose the project and then the mission on each of two visits, for four selections and no additional approvals. The command keeps no destination.

## Scope and review

- The original checkout holds `docs/phase-5.3-plan.md` at SHA-256 `f5e2202d8c3b91fea0be0cc14164dfdc41f9ebb48f93be27e0ded8d684e9d073`. Only the command portion of the first change applies. The [approval contract](phase-5.2-contract.md) remains in force.
- The base was `aa9e2089f00905ad94446b7abb77dc9c16c60b10`. Native executors handled [registration](../index.client.tsx) and [approval](../client/approval.ts) with the [dashboard](../client/dashboard.tsx). The integration lead handled [navigation](../client/workspace.ts), [offline tests](../tests/workspace.test.mjs), [Web tests](../tests/connected/web.mjs) and verification.
- Independent reviewers `/root/review` and `/root/architecture` reviewed those six files at `b90d66a870548e4b0a84ac2715218f60a989daf9`. Both flagged delayed logout, rated medium by the code reviewer and high by the architect. The client locked locally but waited for a pending read before signing out on the daemon.
- Both reviewed the two-file repair at `eb8d68953bffbde186dfc220fd71dccd908da0b3`. Logout now goes out while the read is held. The browser test checks dispatch, and the [connected tests](../tests/connected/approval.test.mjs) check server closure and rejection of the late reply. The copied-link check uses the dashboard entry because closing a screen opened from Settings returns there.
- The reviewed code and tests total 563 added and 54 removed lines against the base. Both review snapshots were committed. The repair received **APPROVE** and **CLEAR** with zero outstanding findings. `omx quality-gates list --stage code-review --json` returned no additional gates. This is a local review only.

## Evidence

- On the first disposable Chrome run, Command Center invoked the workspace callback and opened the dashboard. The second projects read used the same loaded client, with one pairing start, approval and claim in total. Closing the dashboard returned to the original workspace.
- Two workspace IDs shared one directory and project. The display changed with the ID. Archiving removed the label. Restoring the original ID in the fixture did not restore the context. A fresh command did. Offline tests also cover equal names on different hosts, rename, missing project, expiry at 60 seconds, replacement, replay and viewer changes.
- Two independent Chrome profiles enrolled separately on the same fixture account. A copied URL showed enrollment while locked and only the second viewer’s ordinary projects after that viewer approved. Moving the browser clock ahead 61 seconds during a locked command's enrollment left no workspace label. A new command showed it. Each viewer's projects matched their sidebar. Revocation and reload checks used the existing separate trials.
- The command trial counted zero tracker changes, spawn requests or Coordinator changes after setup. It observed no workspace metadata or agent creation requests on the browser sockets. The daemon had zero agents before and after. The local SQLite file matched byte for byte after switching back. Opening the command in Local mode added no Journal requests. Existing regression cases separately script native fixture changes, including answering a question. The plugin did not perform them.
- The Web checks inspected command parameters, browser history state, local and session storage, console output and recent plugin logs for fixture markers and secrets. Only an opaque random lookup was added to the screen URL. These checks do not cover every host cache.

## Mounted screen check

In a temporary copy installed on a separate disposable daemon, a test wrapper kept the real dashboard mounted. It captured the registered command, supplied live workspace snapshots from the SDK and applied the callback’s screen parameters through React state. The first entry used the ordinary Command Center. For each of three replacements the fixture held a project detail response, applied new parameters, checked that the old view disappeared, then released the reply. The order was Beta, Beta, Alpha. Only the current workspace and the projects list returned. Replaying the original lookup showed the global list. A mount identifier stayed constant. A second project with the same display name and two Git worktrees also resolved by their own IDs. The wrapper was only used for verification.

Chrome’s offline flag alone left the project visible for the 12-second observation window. A repeat showed one open WebSocket and no new tracker read during the second after pressing Refresh. Closing the browser socket while offline hid the project and workspace. This verifies the disconnect path. It does not establish immediate detection of a silent outage.

## Repeat on Ubuntu

Use the [isolated environment](phase-5.2-verification.md#repeat-on-ubuntu) with Node 22.22.0, Paseo 0.19.2, temporary homes, relay disabled, existing modules and public Journal `e407d2d0f0d8b77823520d0ef4d4fa6c7e6200e3`. The installed tests use disposable local daemons. Set `PLAYWRIGHT_MODULE` to the existing Playwright ESM entry for Chrome.

| Check on the reviewed code | Result |
| --- | --- |
| `npm run typecheck` | Passed |
| `npm test` | 86 passed |
| `node --experimental-strip-types --test tests/connected/*.test.mjs` | 33 passed |
| `node --experimental-strip-types --test tests/connected/installed.mjs` | 2 passed |
| `node --experimental-strip-types --test tests/connected/web.mjs` | 3 passed |
| `git diff --check` and comparison with the pinned base | Passed |

All 124 tests ran without skips. The additional mounted screen check is separate. Real Mac acceptance is pending. The earlier MacBook confirmation covers only initial setup and the first dashboard read.
