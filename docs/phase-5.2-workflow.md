# Phase 5.2 — One Matron approval per Paseo client

**Goal.** Pair once on each trusted client profile. Let that profile reopen the dashboard without another Matron approval until access is revoked or the key is lost. A second client on the same host must still start locked. Keep the host-wide Local / Remote selector and read-only tracker behavior.

## Wave 1 review and next decision

**Proceed with one approval for initial setup and the first dashboard session. Defer persistent access on every platform.** The Phase 5.1 baseline required two approvals.

- The [pairing probe](phase-5.2-pairing.md) used one Matron device for setup and the first signed read. A second key started locked. Independent revocation worked in the probe, while the shipped [viewer handler](../server/viewer.ts) still checks the host device for every viewer. The integration review reran 14 connected tests, both probe cases and four upstream approval tests. All passed. The probe ran in one process. The [installed tests](phase-5.2-verification.md) later covered the handoff.
- The [client storage probe](phase-5.2-client-storage.md) found that another plugin and another host could sign using the browser's persisted key. A copied profile could still sign after deletion. Memory inside one plugin instance worked across settings and screen mounts on Web. The probe did not test a real switch, the Mac runtime or mobile clients. Do not use IndexedDB or device preferences for this key.

### Next handoff

**Step 3 — native verification.** The [Ubuntu integration checks](phase-5.2-verification.md) cover both clock directions and both entry points. Verify the installed Mac client separately. An existing remote connection needs explicit dashboard approval. Leave that connection in place. Use a disposable account and isolated daemon for fresh setup and revocation tests.

Keep active access in memory across navigation with no fixed timeout. The unused first read expires after 15 minutes. Host revocation still blocks everyone. Persistent keys and independent host revocation remain deferred.

### Original Step 2 assignments and acceptance criteria

**Step 1 reviewed.** The [signed setup contract](phase-5.2-contract.md) and [six offline tests](../tests/approval-contract.test.mjs) are ready. Type checking and all 79 offline tests passed. Step 1 provided only the RPC schemas. The tests model replay and expiration but do not prove that the installed plugin enforces them.

**Step 2 — run three agents in parallel.** Use the same checkout containing the Step 1 changes. Keep `shared/switch.ts`, `shared/viewer.ts` and the contract tests fixed. Report contract issues to the integration owner before changing those files.

| Owner | Files | Deliverable |
| --- | --- | --- |
| Server | `server/`, `index.server.ts`, handler lists in `tests/backend.test.mjs` and `tests/tools.test.mjs` | Implement [signed setup and first access](phase-5.2-contract.md#server-owner--step-2). Reserve the first session only for the winning setup key. Preserve the legacy and CLI paths. |
| Client | `client/`, `index.client.tsx` | Implement [approval polling and key handoff](phase-5.2-contract.md#client-owner--step-2) in memory. Accept a Journal origin pasted with a trailing slash by normalizing it before signing. Keep explicit local confirmation. |
| Verification | `tests/connected/`, `docs/phase-5.2-verification.md` | Prepare [independent acceptance tests](phase-5.2-contract.md#verification-owner--step-2) immediately. Run the installed two-client and UI checks against the integrated changes before declaring success. Use disposable accounts only. |

**Step 3 — review the installed result.** Require one approval and one new device for the initiating client's first session, with another client locked. Test settings and dashboard entry separately. Keep active sessions in memory across navigation without a timeout. After sign-out or key loss, require explicit viewer approval. Do not change the existing host-revocation behavior in this slice. Test independent revocation as a separate follow-up before removing the operator check.

## Starting point and limits

Start from `57cf0d8` or a descendant. Verify with `git merge-base --is-ancestor 57cf0d8 HEAD`. At planning time the MacBook and Ubuntu checkouts have this commit and GitHub main is one commit behind. Use a disposable daemon and public Journal for development. Keep the user's existing connection and native devices untouched.

[Phase 5.1](phase-5.1-viewer.md) pairs a host device in [switch.ts](../server/switch.ts) and another device for each [viewer session](../server/viewer.ts). The second key lives in the mounted screen and the server imposes a 15-minute limit. Removing the timer alone loses access on remount and leaves an abandoned session on the host.

The [Paseo plugin reference](https://paseo.sh/docs/plugins/reference.md) documents host-scoped settings shared across clients and advises against DOM storage in cross-platform components. No supported per-profile secure signing store was identified in the reference or the installed 0.19.2 client declarations. Test the actual 0.21.5 Mac client first. A working Chromium mock proves neither Mac persistence nor mobile support.

The trust boundary is separate client profiles on a trusted daemon. Anyone controlling the daemon OS account or installed plugin code can access server credentials. Two humans sharing one unlocked profile share its key. A Matron approval proves control of an approved device, not the identity of a Paseo user.

## First wave — completed probes

| Owner | Work | Output under docs |
| --- | --- | --- |
| A — Client capability probe | Inspect supported Paseo APIs. On the Mac app, generate a non-exportable signing key and try signing a fresh challenge after screen close, plugin reload, app restart and host reconnect. Repeat with an independent profile, then web and mobile where available. Check key deletion, backup or sync behavior, and whether another host or plugin can request signatures. Use disposable keys only. | `phase-5.2-client-storage.md` with versions, reproduction steps and pass, fail or untested per client |
| B — Pairing and isolation probe | Against the pinned public Journal, test a single approved claim bound to the initiating public key. Prove one device can support host setup and the first read, another client cannot inherit it, and a second approved device can be revoked independently. Test what happens when the original host device is revoked. Inspect existing CLI connections and provider signing requirements. | `phase-5.2-pairing.md` with device counts, denial evidence and proposed changes to the current dual identity checks |

Keep the probes separate from production code. Do not copy live credentials, codes, account details or device identifiers into reports. The integration owner reviews both reports and freezes the request and response schemas before parallel implementation.

## Second wave — remove the duplicate approval

1. **Server and shared contracts.** Bind the initiating public key and proof of possession to the pending host enrollment before displaying the pairing code. Cover the host, plugin, endpoint, expected account, operation and unique challenge. Preserve the existing review of the verified account and device, pending-work checks and atomic backend switch. Bind only that key to the new scope. A ticket, a host management permission or the scope alone cannot open a dashboard.
2. **Client.** Keep the signing key available through the settings-to-dashboard transition, including the scope change. Show the code with instructions to use Matron's Add Agent flow on the device holding the approval key. Poll for approval with one request at a time, stop on cancellation or expiry and retain explicit local confirmation. Explain that approval creates a write-capable agent device. Open the dashboard using a fresh signed challenge after confirmation. Never send a Journal token to the UI.
3. **Independent tests.** Start with two clients on the same installed daemon. Verify one native approval, one new device and a successful first read for A. B sees no records, even with A's scope, ticket, public key or consumed proof. Approve B once using a separate device. Existing CLI connections have no initiating client key, so require one explicit viewer enrollment. Never silently grant a legacy client access.

**Exit.** One approval works through the actual settings and dashboard flow. If durable storage is unavailable, keep the key in memory for the supported lifetime, bound the number of active sessions and clearly state when reapproval is needed. If settings and dashboard cannot share the in-memory key, offer the single-approval path from the dashboard only. Keep the existing path on unsupported clients.

## Third wave — deferred pending isolated key storage

- Persist a client key only where Agent A demonstrated an isolated, supported signing API. Scope it to the client profile, server identity, plugin and connection. Never store private keys in host settings, tab JSON, query caches, logs or plaintext files. If the API is missing, document the smallest upstream Paseo request for per-profile key generation, signing and deletion.
- Keep a private server-side enrollment mapping from the public key to the approved account, endpoint, connection scope and device credential. Reuse the initial device for its initiating client without duplicating its bearer. Other clients use their own devices. Preserve CLI access rules. Existing sessions cannot enroll themselves automatically.
- Separate a durable enrollment from a short-lived session. Renew silently by signing a fresh, single-use, expiring server challenge. Keep signed read counters, scope checks and Journal identity checks before and after each read. A restart invalidates old challenges and sessions. No permanent bearer session or fixed user-facing reapproval timer. See [OWASP session expiration guidance](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html#session-expiration).
- Resolve the current dependency on the operator token explicitly. For independent revocation, validate each enrolled viewer with its own device against the pinned account. Revoking A must block A and its CLI credential while B remains usable. A host-wide disconnect invalidates everyone. Never silently promote B to operator. Keep the existing stricter behavior until the replacement passes isolation tests.
- Provide **Forget this client** to invalidate its registration and sessions and delete its local key. Explain how to revoke the upstream device in Matron. Switching to Local forgets all server enrollments for that connection. A later reconnection, deleted key or changed account requires fresh approval. Network failure hides records and must not trigger automatic pairing.

## Verification and release

Run `npm run typecheck`, `npm test`, `git diff --check` and the [isolated Journal and installed tests](phase-5-verification.md#repeat-on-ubuntu). Extend the existing viewer, switch and installed tests. Use fresh accounts with overlapping record numbers. Record device and approval counts separately from tracker mutations.

- For Wave 2, verify an overnight read and screen navigation require no further approval. Sign-out and reload must lock the screen without creating another device.
- For Wave 3 only, cross the old 15-minute boundary, reopen the screen, restart the app and daemon, then refresh. For each supported profile expect **zero additional approvals or devices**.
- Reject replay, modified record IDs, wrong keys and accounts, copied public state, canceled or expired setup, old scopes, late responses after revocation and concurrent enrollment races. Verify secret-free logs and no stale records after a failed check.
- Verify lost keys, offline recovery, host-wide disconnect and unchanged local SQLite data. Test independent revocation and forgetting one client when those features are introduced. Answer a question in native Matron and verify one refresh clears it. Expect zero plugin tracker writes, worker starts or coordinator changes.
- Before claiming support, repeat on the installed Mac app with a disposable signing-enabled Matron account. Record untested platforms separately. Update the README and roadmap only for demonstrated behavior. Review and deploy separately from two-way Journal work.
