# Phase 5 operator-only verification

This report describes the operator-only baseline at `2575a2f`. See [Phase 5.1](phase-5.1-viewer.md) for the later dashboard authorization flow and updated installed test.

16 December 2026 · Ubuntu · Node 22.22.0 · Paseo 0.19.2

**Operator reads passed. The connected dashboard remains closed to everyone.** Two clients on one installed daemon received only the backend mode, a non-secret scope and the denied state. The private terminal showed the native question, then cleared it on the first successful project read after a scripted native answer. An authorized dashboard refresh remains unproved.

## What ran

| Check | Evidence |
| --- | --- |
| Starting point | A clean export of Paseo Matron `6da7616024b1e8e8cb4974b3a8eac0851f5f491c` passed typecheck and all 67 standalone tests. The initial operator checks used changes on top of that commit. |
| Public protocol | [Journal e407d2d](https://github.com/MatronHQ/matron-journal/tree/e407d2d0f0d8b77823520d0ef4d4fa6c7e6200e3) ran from a separate checkout with its own test helpers, in-memory SQLite, loopback HTTP and WebSockets. The two accounts, approval, answer and other edits were scripted. |
| Initial operator trial | `npm run typecheck`, `npm test` (71 passed, none skipped) and `git diff --check` passed. The opt-in suite passed seven checks. The separate installed test passed once the runner waited for a reachable daemon with its identity and relay status. |
| Installed behavior | A fresh daemon used a private Unix socket, plugins enabled from initialization, relay, voice and dictation off. Install and both reloads reported `running`. Two independent SDK connections had distinct client IDs and the same local daemon authority. An additional loopback daemon served the Chrome UI. |
| Mock boundary | The standalone check substituted the Paseo SDK, intercepted Node socket connections and `fetch`, and observed zero calls during startup, dashboard reads and agent-open hooks. The fresh home was empty. Existing binding, IDs, approval, pending attempt and history survived. This measurement excludes unrelated daemon traffic. |

## Integration review

The final review reproduced two failures and added [regression tests](../tests/backend.test.mjs). A concurrent SQLite reader could block the commit that deleted grants after the backend had already changed. Grants now include the backend scope in their digest. Switching holds the writer lock through the selection change without modifying the database. A second test rejects questions and milestones linked to missions outside the requested view. Authenticated reads also request revalidation and no storage from HTTP caches.

Typecheck, all 73 offline tests, the seven opt-in tests and the diff checks passed. The first installed rerun failed at cleanup when the CLI omitted relay status. Startup still requires the relay to be off. Cleanup checks the reachable daemon's home, private socket and server ID before stopping it. The separate installed smoke test then passed, including both reloads and cleanup.

## Access boundary

[Public protocol tests](../tests/connected/protocol.test.mjs) paired an ordinary reader on each account. Both accounts had project #1 and mission #2 with different native IDs. Each reader resolved the numbers to its own records. Foreign stable IDs returned 404 in both directions. An integration credential received 403 on all three tracker routes.

The first account's native client could read a private-origin project and a private mission inside the ordinary project. Its paired reader received 404 for both hidden IDs. The visible project had two missions in the list and rollup, against three in the native client. The private device and conversation were absent from the returned operator views.

Paseo's installed `PluginHandlerContext` supplies the subprocess's `paseo` API. It supplies no trusted mapping from the caller to a Matron user. The two SDK clients could both read the same standalone fixture. Both were denied after switching, including before reload, after reload and after revocation. Sending a stale scope returned denial. An added account ID and an operator action failed. The viewer calls caused zero Journal HTTP requests. Recent plugin logs contained none of the checked account names, hidden conversation marker, question, milestone or 64-digit hex strings.

This proves denial at the plugin RPC boundary. It does not isolate a shell, another trusted plugin or anyone with the operator's filesystem permissions. No live credentials, real human identity or separate OS users were involved.

## Counts and recovery

[The fixture](../tests/connected/fixture.mjs) records native IDs before enrollment and compares them in memory. Temporary SQLite triggers count inserts, updates and deletes on the tracker, conversation link, comment, note and spawn request tables, plus updates to the Coordinator field. The reader never gets a database handle. Native client and agent operations run separately from the adapter.

| Checkpoint across both accounts | Projects | Missions | Open questions | Comments | Milestones | Mission links | Cumulative audited row changes since seed |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Native seed | 3 | 4 | 1 | 0 | 1 | 4 | 0 |
| Paired reads | 3 | 4 | 1 | 0 | 1 | 4 | 0 |
| Native answer and refresh | 3 | 4 | 0 | 1 | 1 | 4 | 3 |
| Separate recovery run through native status edit, survivor creation and merge | 4 | 4 | 0 | 1 | 1 | 4 | 10 |

The closed item remains in Journal. The merge retains the old project row. The three answer changes and seven further recovery changes came from the native fixture. Reader operations added **zero tracker changes**. The original Coordinator remained selected. The installed run stopped at the answer and revocation. Its independent HTTP trace contained only identity and tracker GETs from the operator after enrollment. The native client closed the item and revoked the device. Journal recorded zero spawn requests. Both Paseo clients counted zero agents before and after the trial. No worker starts were observed.

[Operator tests](../tests/connected/operator.test.mjs) also established the following.

- Expired approval produced no device. Canceling after claim and rejecting a mismatched account left two unselected devices in Matron. The fixture revoked both. Operators must revoke issued devices in native Matron even when setup is canceled.
- A dropped mission response reported unavailability and kept connected mode selected. A fresh read saw the native edit. The old project ID resolved to the survivor with both visible mission IDs intact.
- A response held across a change of account was rejected. In an earlier run a response held across revocation returned one project after a newer read had already reported access denied. After the adapter added a second identity check, the same test rejected both reads. Revocation did not open SQLite.
- A pending reservation blocked switching. Switching back restored the colliding local mission, binding, approval, history and empty pending list. The old tool session and outstanding action grant could no longer act.

## Browser checks and release gate

In the earlier browser trial, Chrome in dark mode showed the installed denial and working Refresh control at 1440 × 960 and 390 × 844. Switching back restored the local dashboard. A separate disposable client entry rendered `NativeDashboard` with invented records and no Journal connection. The project, two missions, question and milestone appeared in columns on wide screens and stacked on narrow screens. The first compact source line and local timestamp clipped. After the heading fix, both wrapped completely at 390 pixels. No native desktop or phone app was tested.

Keep the dashboard closed until the server can authorize an individual viewer. Then repeat the installed test with one authorized and one denied viewer, answer in native Matron and verify one dashboard refresh, stable IDs, no stale data after revocation or account change, and no tracker writes or starts. Repeat the browser checks with authorized records. Human approval and native application switching remain unverified.

## Repeat on Ubuntu

Run from the plugin root with the existing local tooling. Set `JOURNAL_MODULES` to an absolute path to the compatible, already installed public Journal dependencies. No packages are installed. The default `npm test` glob excludes this directory. The explicit [installed test](../tests/connected/installed.mjs) needs Paseo 0.19.2 and util-linux `script`. It creates a private daemon, installs this checkout by path, uses a pseudo-terminal for read commands and stops only its own daemon. Omit the last command to run without Paseo.

```bash
(
  set -eu
  work=$(mktemp -d)
  trap 'rm -rf "$work"' EXIT
  mkdir -m 700 "$work/home"
  export HOME="$work/home" JOURNAL_CHECKOUT="$work/journal"
  git init -q "$JOURNAL_CHECKOUT"
  git -C "$JOURNAL_CHECKOUT" fetch --depth=1 https://github.com/MatronHQ/matron-journal.git e407d2d0f0d8b77823520d0ef4d4fa6c7e6200e3
  git -C "$JOURNAL_CHECKOUT" checkout -q --detach FETCH_HEAD
  ln -s "${JOURNAL_MODULES:?}" "$JOURNAL_CHECKOUT/node_modules"
  run_connected_test() {
    env -i PATH="$PATH" HOME="$HOME" JOURNAL_CHECKOUT="$JOURNAL_CHECKOUT" \
      node --experimental-strip-types --test "$@"
  }
  run_connected_test tests/connected/*.test.mjs
  run_connected_test tests/connected/installed.mjs
)
```

For a single case, replace the two calls with `run_connected_test --test-name-pattern=revocation tests/connected/operator.test.mjs`. For another reader, use `const f = await journalFixture(t)`, then `connect(home, f.base, f.alice.name, f.alice.approve, async () => true)` with a fresh private home. Read `f.alice.project.id` and `f.alice.mission.id`. Compare `f.counts()` around each reader action. The native helpers are `f.answer()`, `f.edit()`, `f.merge()` and `f.alice.revoke(deviceId)`.
