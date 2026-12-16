# Phase 5.2 Wave 2 verification

**One signed Matron approval opened the first dashboard for the initiating client.** Both Settings and the dashboard worked in the installed Paseo Web app. Each run used a fresh daemon, two independent Chrome contexts and a new signing-enabled Journal account. The second client stayed locked until it received a separate approval.

Tested on Ubuntu 24.04.4 with Node 22.22.0, Paseo 0.19.2, Chrome 149.0.7827.200 and Playwright 1.66.0-alpha-2026-11-18. The shared checkout was on `main` at `57cf0d8b18bbedf7ebb27e12d4a68ff005d222c5` with the uncommitted Step 1 contracts and both Step 2 implementations. The [public Journal](https://github.com/MatronHQ/matron-journal/tree/e407d2d0f0d8b77823520d0ef4d4fa6c7e6200e3) checkout was clean and detached at the pinned revision. All Journal data was disposable.

Type checking passed. All 79 offline tests, 32 connected tests, two installed SDK cases and two Web cases passed with no skips. The connected suite includes 18 new acceptance cases. The installed and Web suites run separately.

## Step 3 integration review

Type checking and the diff check passed. All 82 offline tests, 33 connected tests, two installed SDK cases and two installed Web cases passed with no skips against the same Journal pin.

- The [Web trials](../tests/connected/web.mjs) set both browser clocks one second behind the server for Settings and one second ahead for dashboard setup. Each trial covered signed setup, first projects and a separate approval for the second client. The daemon clock stayed unchanged. Signed server deadlines still apply. The client also rejected an expired pairing before sending a poll and allowed a fresh attempt.
- A failed read during navigation could leave a saved signer available on return. The dashboard now invalidates that session even if the previous screen has already closed. An offline test covers invalidation before and after the next screen takes the session.

## Observed counts

The [Journal fixture](../tests/connected/fixture.mjs) enrolled a native approval key with upstream two-factor helpers. It signed the exact pairing code and agent name, and signed revocation requests. The installed SDK test also tried unsigned approval and received 403. The [HTTP audit](../tests/connected/approval.mjs) counted successful approvals and approved claims separately. Pending polls issued no device. Device counts came from the native roster.

| Checkpoint | Successful approvals | Approved claims | New agents | Dashboard access |
| --- | ---: | ---: | ---: | --- |
| Local | 0 | 0 | 0 | Local data only |
| A approved before claim | 1 | 0 | 0 | Local |
| A reviewing the verified device | 1 | 1 | 1 | Local, no tracker fetch |
| A confirmed and opened projects | 1 | 1 | 1 | A only |
| B explicitly enrolled | 2 | 2 | 2 | A and B |
| Both agents revoked | 2 | 2 | 0 active | Neither |

## Evidence

- [Chrome](../tests/connected/web.mjs) used the bundled Web app and the plugin installed from this checkout. Both entry paths accepted a loopback origin with a trailing slash, displayed Add Agent and the write warning, polled automatically and showed the canonical origin and verified account and device before local confirmation. Settings opened the dashboard across the scope change. Only the expected project appeared. One Refresh cleared a question answered through Journal. The trial used dark mode at 1440 × 960 and checked the second client's project at 390 × 844.
- Reloading A's page lost access. Revoking the host blocked B. In a separate run, revoking B locked B while A retained access. In the original run, advancing A's browser clock past 15 minutes locked the dashboard. The follow-up below supersedes that result. No extra pairing started. The checked page URLs, local and session storage, console output and recent plugin logs contained none of the tested credentials, codes or record markers.
- [Installed SDK](../tests/connected/installed.mjs) used two clients on the same isolated Unix socket. A signed setup and a fresh first challenge. B could not use the ticket, public handoff, its own signature or the spent proof. The first read used the reviewed host device. B's explicit viewer claim used its own device. Revoking the host stopped both before another tracker read. Connected dashboard and operator RPCs stayed closed. Legacy switching still needed separate viewer approval. Plugin reload preserved the selected backend, and switching back restored local projects.
- [Handler tests](../tests/connected/approval.test.mjs) registered the real contribution with substitute Paseo transport and host discovery. Independent P-256 callers tested tampered fields, ticket rotation, cross-RPC proofs, early viewer calls, changed record IDs, counters and duplicate or competing nonces. Delayed verification, claims and identity checks tested cancellation and pending work. Two reviewed setups produced one winner. A CLI connection winning during confirmation gave neither client a session. The CLI setup used the underlying connection function. The installed operator reads used a private pseudo-terminal.
- The handler clock checked exact 60-second proof, 600-second pairing, 120-second review and fixed 900-second session boundaries, including an unopened reservation. Held reads were discarded after expiry, sign-out, revocation, disconnect or same-account device replacement. Restart lost proofs and sessions. Dropped confirmation and first-read replies left no reusable client handoff. A dropped Journal response required explicit viewer enrollment after recovery.
- Two accounts shared record numbers but had different stable IDs. Private and foreign records stayed hidden. SQLite triggers recorded zero plugin changes to tracker rows, spawn requests or Coordinator selection. The scripted native answer accounted for three audited changes. Installed clients saw zero Paseo agents before and after the runs. No worker starts were observed. Disconnect restored the saved local dashboard. The signed installed trials revoked the added agents. The remaining in-memory fixtures were destroyed.

## Follow-up after removing the active session timeout

Type checking, 81 offline tests, 32 connected tests, two installed SDK cases and two Paseo Web cases passed. The earlier 900-second deadline now applies only to an unused first-read reservation. Pairing, review and proof deadlines still apply.

- With the server clock advanced 12 hours, both the connecting client and a separately approved viewer could still read projects.
- After moving the Chrome wall clock forward 901 seconds, closing and reopening the Matron screen loaded projects again. After sign-out the same steps left the dashboard locked. Neither trip created another Matron device. Advancing every browser timer together also produced intermittent failed reads, which lock the dashboard. These checks do not establish that access survives device sleep or a dropped connection.
- An offline test filled 16 approved slots. Starting a new pairing left all sessions available. Completing it replaced the least recently used idle session. Another test checked that a saved signer cannot transfer across client instances, hosts or connection scopes.

## Limits

Native Matron actions were scripted against the real public server. No human approval, physical signing device, macOS app, iOS or Android runtime was tested. The clock checks used controlled time. The interrupted read used a dropped loopback response. Browser checks did not inspect every process cache or simulate a physical network change. This covers the [Step 2 verification matrix](phase-5.2-contract.md#verification-owner--step-2). The Ubuntu tests do not establish native client support. Persistent keys and independent access after host revocation remain deferred.

## Repeat on Ubuntu

Use the [isolated setup](phase-5-verification.md#repeat-on-ubuntu) or an existing clean checkout at the pinned commit with its dependencies already available. Set `PLAYWRIGHT_MODULE` to an existing absolute Playwright ESM entry for the Chrome run. From the plugin root run the following.

```bash
(
  set -eu
  work=$(mktemp -d)
  trap 'rm -rf "$work"' EXIT
  mkdir -m 700 "$work/home" "$work/tmp"
  run_isolated() {
    env -i PATH="$PATH" HOME="$work/home" TMPDIR="$work/tmp" npm_config_offline=true \
      JOURNAL_CHECKOUT="${JOURNAL_CHECKOUT:?}" "$@"
  }
  run_isolated npm run typecheck
  run_isolated npm test
  run_isolated node --experimental-strip-types --test tests/connected/*.test.mjs
  run_isolated node --experimental-strip-types --test tests/connected/installed.mjs
  run_isolated env PLAYWRIGHT_MODULE="${PLAYWRIGHT_MODULE:?}" node --experimental-strip-types --test tests/connected/web.mjs
  git diff --check
)
```
