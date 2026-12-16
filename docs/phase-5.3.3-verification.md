# Phase 5.3.3 cross-device acceptance

**PARTIAL · 16 December 2026.** Ubuntu Web passed both worktree returns. Native Mac acceptance was **blocked during the trial and is now deferred**. The Mac apps never connected to the same disposable Ubuntu plugin host and Journal account. No human approval, answer, sign-out or revocation took place in this trial.

## Scope and builds

- The integration lead checked the [read-only workspace flow](usage.md#open-a-mission-from-a-workspace) against the [approval contract](phase-5.2-contract.md) and the first change in the local plan. The reviewed plan had SHA-256 `f5e2202d8c3b91fea0be0cc14164dfdc41f9ebb48f93be27e0ded8d684e9d073`. The trial used merged `main` at `8d629a2cd3a00481c366fe01950c2f68a8be58a5`, equal to local `origin/main`. No implementation or contribution work.
- **Prior evidence.** The [command-only trial](phase-5.3.1-verification.md) needed two selections per visit. The [shortcut candidate](phase-5.3.2-verification.md) passed 131 Ubuntu tests at `4f6f47b`. Only its verification document changed between that revision and the merge. The [earlier MacBook confirmation](phase-5.3.2-verification.md#macbook-acceptance-remains-open) covered one approval and the first dashboard read only.
- **Ubuntu plugin host.** The trial used Ubuntu 24.04.4, Node 22.22.0, npm 10.9.4, TypeScript 5.9.3, Paseo CLI, daemon and client SDK 0.19.2, Chrome 149.0.7827.200 and Playwright 1.66.0-alpha-2026-11-18. [Disposable daemons](../tests/connected/daemon.mjs) verified the plugin path and running status. Only disposable daemons served the plugin for acceptance.
- **Mac client.** The Mac verifier checked installed bundles on macOS 27.2.1 (26B131). MatronMac 1.3.6 build 1 passed strict signature verification as an ad hoc build. Paseo Desktop, its CLI and packaged server were 0.21.5. Host discovery separately reported the connected Mac daemon at 0.21.5. No Mac client loaded a verified copy of the merged plugin. The verifier lacked native UI access.
- **Mac CLI smoke passed.** On a separate disposable Mac daemon, the Mac verifier matched the private Unix socket, home and server ID, then obtained empty agent, workspace and plugin lists after waiting 45 seconds. Both CLI and daemon reported 0.21.5. The test established local CLI connectivity only. A standalone Mac SDK handshake and a connection to the Ubuntu plugin remain unverified.

## Acceptance results

The native checks below remain deferred. The Ubuntu results come from this scripted trial.

| Criterion | Ubuntu evidence | Native Mac gap |
| --- | --- | --- |
| Fresh access and locked command | **PASS.** One signed approval, claim and device through first projects. In the mounted adapter trial, a locked invocation followed by a 61-second browser clock shift yielded the global list after enrollment. A new command showed workspace context. | Human approval and command on this build. |
| Project and two workspace missions | **PASS.** Command Center opened the dashboard. The second worktree offered the saved project. Each explicit mission returned with one **Open**, zero searches and zero extra approvals. Both fresh reads matched the original parent and distinct mission IDs. | Both real worktree returns and ID comparisons. |
| Sidebar and second viewer | **PASS.** Sidebar matched the full visible projects list without context. Copied links showed enrollment while locked. After separate same-account approval the second Chrome profile saw its ordinary list and no inherited choices on either command. | Native sidebar and independently enrolled client. |
| Question and one Refresh | **PASS for scripted reply.** A separate [fixture client](../tests/connected/fixture.mjs) posted a comment. The same item contained its ID and actor `user`, remained open and awaited the agent. One Refresh removed the pending question. [SDK readers](../tests/connected/installed.mjs) retained the mission and milestone IDs without the reply body. Separate item-close tests do not count as replies. | Human answer, actor and thread in Matron, then one Paseo refresh. |
| Session end and recovery | **PASS for tested interruptions.** Sign-out during a held read and reload locked the viewer. Closing Chrome sockets offline hid context. Reconnection stayed locked. Explicit reapproval restored reads with empty choices and the original mission IDs. | Native sign-out, reload, interruption and recovery. Silent outage detection time remains unknown. |
| Revocation | **PASS.** Revoking the second device during a read locked that viewer while the first retained access. A separate SDK run showed host revocation blocked both. The disposable device roster returned to baseline. | Native device ownership, revocation and cleanup. |
| Stale or changed targets | **PASS.** Same-path archive and restore cleared the pair. The [mounted screen trial](../tests/connected/mounted.tsx) covered successive commands including repeats, a second repository, rename, cancel, replace, forget, move and merge. | No native navigation or stale-screen observation. |
| Privacy and side effects | **PASS on audited surfaces.** No plugin tracker changes, spawn requests or Coordinator changes. No observed worker starts or workspace metadata updates. SDK metadata matched. Standalone SQLite bytes matched after switching back. In the checked-in Web suite, the Local command sent zero Journal requests. | Repeat the audit during human use. |

## Ubuntu repeat and audit

The integration lead followed the [isolated repeat](phase-5.2-verification.md#repeat-on-ubuntu) with scrubbed environments, temporary homes, relay disabled, existing modules and a clean detached public Journal at `e407d2d0f0d8b77823520d0ef4d4fa6c7e6200e3`. All 131 tests passed without skips.

| Command | New result |
| --- | --- |
| `npm run typecheck` | Passed |
| `npm test` | 91 passed |
| `node --experimental-strip-types --test tests/connected/*.test.mjs` | 34 passed |
| `node --experimental-strip-types --test tests/connected/installed.mjs` | 2 passed |
| `node --experimental-strip-types --test tests/connected/web.mjs` | 4 passed |

**Additional Web check, outside the 131.** The integration lead combined the [Web suite](../tests/connected/web.mjs) setup, real command and `openMission` checks with its temporary Git repository and worktree creation helpers. The temporary test used the unchanged checkout plugin without the mounted adapter. It verified different directories and workspace IDs under one Paseo project. Each Open issued GETs for projects, the saved project and the saved mission in order. The first approval covered both returns. The second profile and recovery after socket closure each required their own approval. All three claims were accounted for and the final device list matched the original.

To repeat the extra check, use the same isolated environment. In a temporary test, call `setup(t, "dashboard", 0)` and enable the Web suite’s socket interception for the disconnect step. Create Alpha and Beta with worktree isolation. Use Command Center on each visit. Save the project and first mission in Alpha, open the suggestion in Beta and save the other mission. Revisit Alpha then Beta using `openMission`. After the scripted reply, sidebar and peer checks, hold the project response during Open, close sockets offline, release the response and reconnect. Verify the lock before approving again. Check both workspaces for empty choices, reselect each mission and compare the new requests with the original IDs.

**Audit boundary.** Scripts seeded accounts, records and Coordinator, signed approvals, changed fixture records and revoked devices. The plugin paired and read. [Request and device checks](../tests/connected/approval.mjs), SQLite triggers, browser socket checks and before/after agent lists covered the disposable trials. The only plugin query parameter was an opaque lookup. The checked-in Web suite found none of the tested credentials or association markers in the sampled URLs, history state, local and session storage, console or recent plugin logs. Other caches and native storage were outside the check.

**Independent Ubuntu check.** An independent verifier ran the real plugin handlers with substitute Paseo transport and a separate signed loopback fixture at the same revisions. Two starts, two scripted approvals and two claims issued distinct devices on one account. Five host and three peer tracker reads matched their claimed devices. Both mission IDs matched. Reads changed zero audited rows. The scripted reply added one comment across three audited row operations. Pending questions fell from one to zero for both viewers. No spawn request or Coordinator change occurred. Revoking the peer denied its next read while the host still worked. Host revocation then denied its next read and restored the original device list. The verifier closed the listener and checked ownership before cleanup.

## Defects and test limitations

No plugin defect was reproduced. The Ubuntu verifier’s first two attempts stopped during fixture setup and with a missing `JOURNAL_CHECKOUT`. The independent result above comes from the successful repeat. The first supplementary Web attempt omitted the test helper `hold`. The integration lead included the existing helper and repeated the trial successfully.

On Mac the first isolated starts hit `EPERM`. An early Unix socket run returned HTTP 503 for agent and workspace lists. This did not recur after the readiness wait. The cause remains unknown. The Mac sandbox blocked a background speech-model download attempt. The Mac verifier verified ownership and removed the temporary homes after shutdown.

## Independent review

An independent Ubuntu reviewer checked the plan, Git revisions, test sources, repeat logs, temporary worktree check and local documentation. The reviewer agreed with **PARTIAL** overall, **PASS** for Ubuntu Web returns and **BLOCKED** for the native trial. The reviewer had the two verifiers’ reports but lacked their raw artifacts. The review clarified the prior Mac evidence, mounted clock test, scope of browser and Local checks, and reproduction steps.

## Native follow-up

The native trial is deferred. When it resumes, check one observation at a time. The existing Paseo profile can be used if the disposable host can be selected without changing live connections or sessions. First verify a private route from Mac Paseo to a disposable Ubuntu daemon serving the tested plugin revision. Native Matron must use the same test Journal and account as that daemon. Compare host, origin, account and fixture IDs locally before approval. The Ubuntu loopback fixtures were temporary and cannot be reused from the Mac.

Then repeat the [workspace steps](usage.md#open-a-mission-from-a-workspace) and [session choices](usage.md#remember-a-destination-for-this-session) against the criteria above. Use the pending question number in native Matron, verify the reply and actor in that thread and refresh Paseo once. Compare the audit before and after each human action. Revoke only devices added by the trial after checking ownership. Keep codes, credentials and personal information out of the evidence.
