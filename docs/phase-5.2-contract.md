# Phase 5.2 Wave 2 Step 1 — Single approval contract

**Only a fresh Local → Remote setup can give its signer a first session.** A approves one code in Matron, reviews one newly issued agent in Paseo and signs for the first projects list. B stays locked. No host permission, ticket, code, public key, scope, session ID or combination of public fields authorizes a read.

This is the [Wave 2 handoff](phase-5.2-workflow.md#next-handoff) at `57cf0d8`. The [pairing probe](phase-5.2-pairing.md) used a wrapper. The [storage probe](phase-5.2-client-storage.md) found that persisted keys failed isolation. The original contract preceded both handlers. See the [integration results](phase-5.2-verification.md) for the implemented flow. This contract assumes trusted Paseo transport, plugin code, daemon and OS. Possession of a signing key does not identify a human.

## Wire contract

Use [shared/switch.ts](../shared/switch.ts) for `setupRpc` (`journal.setup`, `SetupRequest`, `SetupReply`, `SetupIntent`, `Challenge`, `FirstSession`) and [shared/viewer.ts](../shared/viewer.ts) for `firstViewerRpc` (`viewer.first`, `FirstViewerRequest`, `FirstViewerReply`). Parse strict objects. Keep the existing `journal.switch`, `viewer`, CLI and dashboard contracts separate. A legacy switch can only select a backend. Never accept its tickets in setup or issue a first session from an existing selection.

Both new RPCs use two calls per operation. The first call issues a challenge only. It must never start pairing, expose a code, claim a device, confirm a switch or fetch records.

| Call | Request | Successful reply |
| --- | --- | --- |
| `journal.setup` | `{action:"challenge", intent}` | `{state:"challenge", challenge}` |
| `journal.setup` | `{action:"prove", nonce, signature}` | Result of the stored intent below |
| `viewer.first` | `{action:"challenge", scope, session}` | `{state:"challenge", challenge}` for the reserved session only |
| `viewer.first` | `{action:"prove", nonce, signature}` | `{state:"ready", view}` with a [native projects list](../shared/native.ts) |

Either setup call can return `{state:"error", reason}` with `denied`, `pending-work`, `account-mismatch` or `unavailable`. Use generic denial for invalid proofs and missing, expired or stale state. Either first-view call can return only `{state:"denied"}` on failure. Reject malformed requests at parsing. Build replies from allowed fields. Never pass through provider errors, a Journal token, poll secret, binding hash or private key. Keep secrets out of logs, including parse errors and request dumps.

Every intent includes `{serverId, localScope, endpoint, account, publicKey}`. Use selected host `host.id` and independently compare to `(await paseo.hosts.list()).self.serverId` on the server. Use the actual standalone scope (`"default"` or UUID), canonical HTTPS origin without trailing slash (HTTP only for a 127.0.0.1 fixture), trimmed case-sensitive account name and fresh public key. Require [origin(endpoint)](../server/backend.ts) to equal the submitted endpoint. Import and validate the point. Schema checks alone cannot do either job.

| Intent adds | Result of a valid proof |
| --- | --- |
| `{action:"pair"}` | `{state:"pairing", ticket, code, expiresAt}` |
| `{action:"check", ticket}` | `{state:"pending"}` or `{state:"review", ticket, source, expiresAt}` |
| `{action:"confirm", ticket, accountId, deviceId}` | `{state:"changed", mode:"connected", first}` |
| `{action:"cancel", ticket}` | `{state:"canceled"}` for the live pairing or review only |

- `source` is exactly `{endpoint, account, accountId, deviceId}`. IDs are positive integers. Confirmation must reproduce the verified source and use the replacement review ticket.
- `first` is exactly `{serverId, localScope, endpoint, account, publicKey, accountId, deviceId, pluginInstance, scope, session, expiresAt}`. The server chooses a new connected UUID scope at commit and a separate random session UUID. No caller proposes the new scope. The first-read signature links it to the old scope and reviewed device.
- `challenge` is exactly `{pluginInstance, nonce, expiresAt}`. The fixed signing domains identify Paseo Matron. Generate `pluginInstance` once with `randomUUID()` inside each server contribution, shared across both handlers and the scope change. This distinguishes even two installations with the same code. Pin it from the first challenge in the matching client entry closure. Reject changes. Never derive it from a caller, a display label or an assumed installation name.
- Generate each nonce and ticket independently with `randomBytes(32).toString("hex")`. All times are absolute Unix milliseconds. Accept only while server time is strictly below the deadline. Each nonce expires at the earlier of issue time + `challengeLifetimeMs` (60 seconds) and its parent ticket or session deadline. No sliding expiry.

### Signed bytes

Sign UTF-8 of the exact compact `JSON.stringify` array returned by `setupMessage(intent, challenge)` or `firstMessage(first, challenge)`. Use Web Crypto ECDSA P-256 with SHA-256, uncompressed raw public key (04 plus 64 bytes) and raw 64-byte r || s signature, all lowercase hex. No object serialization or extra hashing. Reconstruct from the server's frozen snapshot. The client signs its own requested intent or checked handoff only.

```text
["paseo-matron/setup/v1",serverId,pluginInstance,localScope,endpoint,account,publicKey,action,ticketOrNull,accountIdOrNull,deviceIdOrNull,nonce,challengeExpiresAt]
["paseo-matron/viewer/first/v1",serverId,pluginInstance,localScope,scope,endpoint,account,accountId,deviceId,publicKey,session,sessionExpiresAt,1,"projects",null,nonce,challengeExpiresAt]
```

Pair uses a null ticket. Only confirm has non-null IDs. The pairing ticket identifies exactly one code and server-held poll secret. The review ticket identifies exactly one verified claim. A signed cancellation names its ticket and cannot confirm it. No proof can move between RPCs, operations or installation lifetimes.

## Server owner — Step 2

Own [server/](../server/) and [index.server.ts](../index.server.ts). Register both handlers. Keep setup state across the runtime swap, with separate storage from [legacy tickets](../server/switch.ts). Reserve the first session inside the winning connected runtime only.

1. **Issue and consume.** Store each nonce with its RPC, exact immutable intent or reserved first session, pinned key, deadline and current step identity. Require matching host, instance, mode, scope, operation and ticket or reservation on issue and use. Reject key substitution even with a valid signature by the new key. Bound outstanding challenges and in-flight work, sweep expired entries and retain the existing limits of 16 setup operations, 16 pending viewer slots including reservations and 16 active viewers. Issuing another challenge must never replace a key, invalidate a valid proof or extend a deadline.
2. **Serialize each transition.** After async verification, synchronously recheck the same live entry, step, deadlines and selection. Consume the nonce, retire competing proofs for that operation and mark the step busy before any await or side effect. Only one non-cancel request can win. Reject duplicates before Journal traffic. Never restore spent proofs on failure. Revalidate after awaits and before publishing results. A signed cancel can invalidate a busy step before commit. Suppress late claim, review and switch results. After atomic selection a late cancel cannot undo it. On uncertain outcome refresh the selection and stay locked.
3. **Pair and check.** Require Local and no pending work. Only after pair proof call `startPair`. Pin the key and target before releasing the code. Limit the ticket to start time + min(provider lifetime, 600 seconds). On each signed check use only its stored poll secret. Pending clears busy, retains the same ticket and deadline and requires a fresh challenge. At approval claim once. Verify the exact account name through `/me`, take its ID and the claim's device ID. Retire the poll secret, pairing ticket and all its challenges. Issue an independent review ticket for 120 seconds. Stay Local.
4. **Confirm.** Match every reviewed field. Use [commitConnection](../server/connected.ts) with a live-step guard through the final identity check, SQLite pending-work lock and atomic expected-scope selection. Consume the review once. Concurrent setups or CLI changes can have at most one winner for the old scope. Retire losing steps. Reopen the runtime for the returned scope and compare the selected binding, source and scope with the exact winning claim. Only then reserve `first` with that key and a reference to the selected host credential. Store no second bearer. Set the unused reservation deadline to commit time + `handoffLifetimeMs` (900,000 ms). If handoff fails after commit, keep the host selection and require separate viewer approval. Never rebuild a reservation from disk.
5. **First access.** An unactivated reservation rejects all ordinary `viewer` calls, including `claim` and signed sequence 1 reads. Only its fresh first proof can consume sequence 1 and start one projects read. Check the [backend binding](../server/backend.ts), exact session, key, device, deadlines, scope and account before and after the read. Keep [viewer](../server/viewer.ts) host identity checks around `readDevice`, including for B. A uses the host device, B uses its own device. Check account ID and name. `/me` alone cannot distinguish same-account devices. Never retry with another credential. Discard delayed results on any change or failure.
6. **Continue or close.** Only a successful first read activates ordinary `viewer` with the same key, scope and session. Active sessions have no time limit. Keep up to 16 active sessions and 16 pending sessions per connection. Only a successful new read can displace the least recently used idle session. Use existing `message(scope, session, seq, action, id)` from sequence 2, strict next counters, one read at a time and signed logout. Never allow `claim` or another first read to renew it. Keep connected dashboard and operator RPCs locked. Permit identity and tracker GETs only after pairing. No tracker writes, worker starts or coordinator changes.

Clear expired, canceled or failed operations and their secrets. On sign-out invalidate the session and suppress late replies. On disconnect to Local, scope replacement, plugin close or restart invalidate affected challenges, tickets, reservations and sessions. Drop the in-memory key association at expiry even if no dashboard opened. A host revocation must still block all viewers. Session cleanup leaves the host selection intact. Explain how to revoke abandoned agents in Matron, including after mismatch, cancellation or lost replies. Revoking A's active host device also breaks the host connection.

## Client owner — Step 2

Own [client/](../client/) and [index.client.tsx](../index.client.tsx). Extend the [signer](../client/proof.ts) with the two shared encoders. Keep a non-exportable key and operation state inside one contribution closure shared by settings and dashboard. Scope it to the selected server, plugin instance and exact transition. No globals, IndexedDB, preferences, files, settings, tab JSON, URL parameters, query caches or logs for key material or handoff. Keep records out of shared caches.

- Begin only on explicit user action. Verify the target and pin the plugin instance. Show only the proven pairing code. Direct the user to **Add Agent** in Matron on the device holding the approval key. Warn that this creates a write-capable agent and changes the Journal for everyone on the host. Never request native credentials. Poll with one signed check at a time, stopping on cancellation, expiry, failure or review.
- Show the verified origin, account name, account ID and device ID. Require explicit local confirmation. Compare the returned `first` to the exact key, host, instance, old scope and review. Save it with the signer **before** invalidating the scope query or navigating. Only public mode and scope belong in that query. Keep this transition through the expected remount. Reject a different connection, stale response or unowned handoff.
- On dashboard entry verify the selected connected scope, take the handoff once and request a fresh first challenge. Check the instance and deadlines. Sign and validate `ready` against the same source, scope and projects kind. Transfer signer and counter 1 into the active dashboard session. Never replay a proof on retry. Clear records on failed checks or offline state. Ignore late replies after unmount, logout or selection change.
- Stop timers and drop pending references on cancellation, expiry, key loss, unrelated host or scope change and plugin cleanup. Send signed cancellation while the ticket is live when possible. Use signed logout for an active session. On navigation retain the signer and counter in memory for the same host and scope. Wait for any in-flight read before signing a fresh projects request on return. Unused reservations expire server-side. Never pair automatically. After key loss or expiry offer the separate viewer flow. B, CLI and legacy selections always start there.
- If settings cannot share the instance across a real switch, offer one-approval setup from the dashboard only. Keep the existing host-only path on unsupported surfaces. If even the dashboard loses continuity, stay locked and offer explicit viewer enrollment where signing works. Without Web Crypto keep reads locked. Never recover by attaching a replacement key to the host.

## Verification owner — Step 2

Own [tests/connected/](../tests/connected/) and a separate verification report. The [offline vectors](../tests/approval-contract.test.mjs) run with `node --experimental-strip-types --test tests/approval-contract.test.mjs`. They parse exact wire shapes and check canonical bytes, real disposable P-256 signatures, field changes, wrong keys and counter/record binding. The last two tests model a live operation with a clock and competing proofs. **They do not exercise handlers, Journal, persistence, the UI or atomic selection.** A valid schema or signature alone says nothing about current authorization.

Repeat the [isolated checks](phase-5-verification.md#repeat-on-ubuntu) against real handlers and an installed disposable daemon. Record the following evidence separately.

| Case | Required result |
| --- | --- |
| Two clients, each entry surface in a fresh run | Count one native approval, one claim and one new device for A through first projects. Confirm the settings remount or record the dashboard-only fallback. Verify native signing and actual UI separately from SDK clients. |
| B copies all public state, signs with another key, replays a spent proof or tries v1 early | No records or tracker traffic. No code before pair proof. B needs one separate viewer approval and device. Repeat with CLI and legacy selections. |
| Wrong account, modified origin, host, instance, IDs, key, ticket, scope, nonce, operation, expiry or record | Reject before the protected action. Check ticket rotation, cross-RPC misuse and same-account device substitution. Verify no leaked secrets in replies, logs or caches. |
| Delayed verification, poll, identity, commit or read | Race duplicates and distinct nonces, cancellation, pending workers, concurrent enrollments, CLI switches, disconnect, logout and revocation. At most one winner. No stale records, replaced keys or late grants. |
| Exact deadlines, key loss, reload, offline and reconnect | Expire proofs, tickets and unused reservations at their boundaries. Verify active sessions survive overnight. No renewal or automatic devices. Host revocation blocks both, B revocation blocks B. |
| Overlapping record numbers on two accounts | Confirm isolation, unchanged SQLite, zero tracker writes, launches or coordinator changes and one refresh after a native answer. Clean up disposable devices. |

Report untested platforms explicitly. Durable access and independent host revocation remain deferred.
