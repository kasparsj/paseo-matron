# Phase 5.2 Wave 1 — Pairing and isolation

**One approval worked for host setup and A’s first signed read.** A temporary Node probe used one Journal agent for both. B started locked and needed its own approval. Each device could then be revoked independently. **The current plugin still blocks B when the host device is revoked.** Keep that safeguard until a replacement passes the integration checks below.

16 December 2026 · Ubuntu 24.04.4 LTS · Node 22.22.0 · `@getpaseo/plugin` 0.19.2 · Paseo Matron `57cf0d8b18bbedf7ebb27e12d4a68ff005d222c5` · public Journal 0.1.0 at `e407d2d0f0d8b77823520d0ef4d4fa6c7e6200e3` (clean detached checkout).

## What was observed

The [fixture](../tests/connected/fixture.mjs) ran on loopback with in-memory SQLite, two disposable accounts with overlapping record numbers and scripted native requests. A and B represent two independent, non-exportable P-256 key pairs on one simulated host. Both enrolled against the same account. The second account tested isolation. No installed daemon, UI or physical device was involved.

| Checkpoint in each fresh run | Successful Matron approvals | New agents issued so far | Selected account’s devices |
| --- | ---: | ---: | ---: |
| Seed | 0 | 0 | 3 |
| A approved, before claim | 1 | 0 | 3 |
| A claimed, still Local for review | 1 | 1 | 4 |
| A confirmed and read, B denied | 1 | 1 | 4 |
| B approved, before claim | 2 | 1 | 4 |
| B claimed and read | 2 | 2 | 5 |
| Either device revoked | 2 | 2 | 4 |
| Survivor revoked during cleanup | 2 | 2 | 3 |

Counts use native `GET /devices`. The seed includes one client and two agents. The other account had two devices at start and finish. Journal excludes integrations from this list. Local confirmation and challenge signatures add no Matron approvals.

- **A’s claim.** A test wrapper verified A’s signature before calling the real [switch handler](../server/switch.ts). It held A’s public key through the code, claim and review, required another proof for confirmation, then associated only A with the newly selected scope. The first signed read used the selected device through [readDevice](../server/connected.ts). One claim request had occurred. The server kept the poll secret and bearer. No second viewer pairing took place.
- **B’s isolation.** B could neither sign for A’s public key nor open a view with its own unregistered key. Both attempts made zero HTTP requests. B then signed for a separate pairing and claim. Its bearer and device differed from A’s. The first list for each key and the survivor’s list traced exactly `GET /me`, `GET /projects`, `GET /me` with that reader’s bearer alone. Only the expected ordinary project appeared. A private mission was unavailable. Serialized switch replies and returned views contained neither bearer nor either poll secret.
- **Replay and failure.** An altered setup proof, the wrong key at confirmation, reuse of the confirmation ticket and a changed mission ID failed. Concurrent submission of the same first-read signature yielded one result and one denial. Another replay made no request. A pending poll granted nothing. Using the display code as the poll secret returned 404, agent approval 403, duplicate native approval 409 and a spent poll secret 404. The [baseline](../tests/connected/viewer.test.mjs) also rejected a different account before tracker access, old scopes and expired sessions. A failed account check after claim can leave an agent to revoke.
- **Time and selection.** With the process clock advanced 16 minutes, the old unused challenge failed. Fresh signatures from the same in-memory keys read successfully with five devices and no new approval. This exercised fresh one-use challenges in the probe. The [current viewer](phase-5.1-viewer.md) still expires after 15 minutes. Switching to Local denied the surviving probe key before HTTP. Native cleanup was separate.
- **Tracker audit.** Both runs and the CLI control ended with unchanged fixture counts and zero audited changes. Across both accounts there were 3 projects, 4 missions, 1 item, 1 milestone, 4 mission links and zero comments, project notes or spawn requests. Triggers saw no coordinator update. The read path used GETs only. Pairing and revocation changed device state. A separate negative test used the host bearer to attempt approval and got 403. No worker runtime was started.

### Revocation results

Each probe run held a successful project response for the device being revoked, revoked it, checked a fresh read, then released the response. The revoked bearer returned 401 on `/me`. Both the fresh and held reads failed. The backend stayed connected.

| Device revoked | A’s signed read | B’s signed read | CLI operator read |
| --- | --- | --- | --- |
| B | Allowed | Denied | Allowed |
| A, also the host | Denied | Allowed with B alone | Denied |

**Current control.** The [CLI](../server/connection.ts) uses `connect` and `readConnected`. Running those functions and the real [RPC handlers](../index.server.ts) with a substitute SDK produced 3 → 4 devices for CLI setup. The selection had no client public key. Ordinary dashboard access and a signed request for an unknown session were denied without HTTP. A separate [viewer](../server/viewer.ts) claim stayed pending until approval, then increased the count to 5. Its read checked host, viewer, tracker with viewer, viewer, host in that order. Revoking the host left 4 devices. The viewer failed at the first host `/me` and never requested records. This is the dual identity dependency. The CLI terminal prompts were outside this test.

### Signing-enabled Journal

The ordinary fixture has no active Matron approval key. A separate run used Journal’s `test/approval-helpers.js` with `startWithKey`, two-factor setup, a second signed-in client and `signAccount`. Two client devices became three devices on claim and returned to two on revocation.

- Unsigned `POST /pair/approve` returned 403 `approval_required`. Signing with a key attached to another client returned 400 `wrong_device`. The pair remained pending. A matching account statement succeeded. Replaying it returned 400 `nonce`. The claimed agent could read identity and projects with its bearer.
- Unsigned revocation of that agent returned 403. A signed `revoke_device` succeeded and the agent then received 401. The upstream tests also passed for the password plus TOTP revocation alternative and for mismatched pairing code or name.
- Journal’s `src/http.js`, `src/pairing.js` and `src/approval-keys.js` bind native approval to the calling client, Journal, user, key, time, single-use nonce and `pair_bridge` subject with the exact code and agent name. Long names use the bounded hash form. Claim consumes the poll secret and issues an ordinary write-capable agent. **Journal does not bind that claim to a Paseo key.** Keep approval in Matron on the device holding its approval key. A Paseo signature only proves possession to the plugin. Never collect Matron signing keys, passwords or second factors in Paseo.

## Recommendation for integration review

1. Bind the pending setup to a verified initiating key before showing the code. Bind fresh proofs to host, plugin, origin, expected account, operation and scope. Carry the binding across ticket rotation, verified account and device review, explicit confirmation and atomic scope change. Preserve expiry, cancellation and pending-work checks. Today the [switch contract](../shared/switch.ts) accepts tickets without a key. The probe wrapped it in one process. It did not secure existing RPCs or test a race between independent callers.
2. Reference the operator credential once for A. Keep B’s credential separate and server-only. Bind each enrollment to the immutable connection, device and key. Journal’s `/me` identifies the account only, so it cannot detect a same-account device swap. Preserve [backend binding checks](../server/backend.ts) and check the enrollment itself before and after each read. For an independently enrolled viewer, use its own device against the pinned account ID **and** name on both sides of the tracker GET. Keep the tracker read-only. Require fresh single-use challenges for short sessions and preserve scope checks, signed counters, expiry, late-response rejection and denial on failure. Never retry with another token or promote B to operator. Host disconnect must invalidate everyone.
3. Leave existing CLI selections operator-only. Require one explicit viewer enrollment for each client. Neither a shared scope, a ticket, daemon management access nor an old session proves who initiated a connection. Keep records out of shared caches. Explain the write authority and how to revoke abandoned devices in Matron.
4. Keep current checks until installed tests prove isolation, key continuity, revocation during reads, concurrent enrollment and disconnect. Durable key storage, restart recovery, actual settings-to-dashboard handoff and human approval remain unverified. The simulated clock establishes no persistence guarantee. Review the separate client findings before promising access until revocation.

## Repeat the checks

The baseline passed 14/14, the extended temporary probe passed 4/4 (both revocation orders, CLI control and signing), and the upstream selection passed 4/4. The shorter reproduction below passed 2/2. It repeats the core claim, denial, replay, counts and revocation matrix. The extra trace, timing and held-response checks above used temporary instrumentation. For the latter, follow the response interception in the [viewer tests](../tests/connected/viewer.test.mjs) and revoke before releasing `res.end`.

From the plugin root, set `JOURNAL_CHECKOUT` to a clean disposable checkout with existing dependencies as in [isolated setup](phase-5-verification.md#repeat-on-ubuntu). This uses a fresh export and runs no installed test.

```bash
(
  set -eu
  j=${JOURNAL_CHECKOUT:?Use an absolute disposable checkout path}
  test "$(git -C "$j" rev-parse HEAD)" = e407d2d0f0d8b77823520d0ef4d4fa6c7e6200e3
  test -z "$(git -C "$j" status --porcelain)"
  work=$(mktemp -d)
  trap 'rm -rf "$work"' EXIT
  mkdir -m 700 "$work"/{home,tmp,plugin,upstream}
  git archive 57cf0d8b18bbedf7ebb27e12d4a68ff005d222c5 | tar -xf - -C "$work/plugin"
  git -C "$j" archive HEAD | tar -xf - -C "$work/upstream"
  ln -s "$PWD/node_modules" "$work/plugin/node_modules"
  ln -s "$j/node_modules" "$work/upstream/node_modules"
  awk '/^```js$/ {emit=1; next} /^```$/ {emit=0} emit' docs/phase-5.2-pairing.md > "$work/plugin/repeat.mjs"
  run_probe() {
    env -i PATH="$PATH" HOME="$work/home" TMPDIR="$work/tmp" JOURNAL_CHECKOUT="$j" \
      node --experimental-strip-types --test "$@"
  }
  cd "$work/plugin"
  run_probe tests/connected/*.test.mjs
  run_probe repeat.mjs
  cd "$work/upstream"
  run_probe --test-name-pattern='POST /pair/approve|with a key on the account, (revoking another device|another device is revoked)' \
    test/account-approvals.test.js test/approval-lockdown.test.js
)
```

<details>
<summary>Disposable Node test extracted by the command above</summary>

This test keeps the expected public key in a closure per challenge. It uses a fresh challenge per read, with no persistent session or proposed wire format.

```js
import test from "node:test"
import assert from "node:assert/strict"
import { randomUUID, subtle } from "node:crypto"
import { fixture } from "./tests/fixture.mjs"
import { journalFixture } from "./tests/connected/fixture.mjs"
import { backend } from "./server/backend.ts"
import { switches } from "./server/switch.ts"
import { startPair, claimPair, identity, readDevice, readConnected } from "./server/connected.ts"

const key = () => subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"])
const alg = { name: "ECDSA", hash: "SHA-256" }
for (const hostFirst of [true, false]) test(hostFirst ? "revoke host" : "revoke peer", async t => {
  const { home } = fixture(t)
  const f = await journalFixture(t), u = f.alice, before = f.counts()
  const count = async n => assert.equal((await f.call(u.token, "/devices")).devices.length, n)
  const A = await key(), B = await key(), api = switches(home)
  t.after(api.close)
  const scope = backend(home).scope
  const send = (action, data) => api.handle({ scope, action, ...data })
  // Each test closure holds one server challenge and the expected public key.
  function once(pub, fields, act) {
    const bytes = Buffer.from(JSON.stringify(["probe", "test-host", "paseo-matron",
      f.base, u.name, ...fields, randomUUID()]))
    const expires = Date.now() + 60000
    let used = false
    return {
      sign: client => subtle.sign(alg, client.privateKey, bytes),
      async run(sig) {
        if (!await subtle.verify(alg, pub, sig, bytes) || used || Date.now() >= expires) return null
        used = true
        return act()
      },
    }
  }
  await count(3)
  const begin = once(A.publicKey, ["pair", scope], () => send("pair", { endpoint: f.base, account: u.name }))
  assert.equal(await begin.run(await begin.sign(B)), null)
  const pair = await begin.run(await begin.sign(A))
  await u.approve(pair.code)
  await count(3)
  const review = await send("check", { ticket: pair.ticket })
  await count(4)
  const commit = once(A.publicKey, ["confirm", scope, review.ticket, review.source],
    () => send("confirm", { ticket: review.ticket }))
  assert.equal(await commit.run(await commit.sign(B)), null)
  const changed = await commit.run(await commit.sign(A))
  const host = backend(home)
  assert.ok(changed.state === "changed" && changed.scope === host.scope && host.accountId === u.id)
  const devices = new Map([[A.publicKey, host]])
  const read = pub => once(pub, ["projects", host.scope, host.accountId, 1], async () => {
    if (!devices.has(pub) || backend(home).scope !== host.scope) return null
    return (await readDevice(home, devices.get(pub), "projects")).projects.length
  })
  const first = read(A.publicKey)
  assert.equal(await first.run(await first.sign(B)), null)
  const proof = await first.sign(A)
  const results = await Promise.all([first.run(proof), first.run(proof)])
  assert.deepEqual(results.sort(), [1, null])
  const run = op => async client => op.run(await op.sign(client))
  assert.equal(await run(read(B.publicKey))(B), null)
  await count(4)
  const join = once(B.publicKey, ["join", host.scope, u.id], () => startPair(f.base))
  const pending = await run(join)(B)
  await u.approve(pending.pair_code)
  await count(4)
  const claim = once(B.publicKey, ["claim", host.scope, u.id, pending.pair_code],
    () => claimPair(f.base, pending.poll_token))
  const peer = await run(claim)(B)
  assert.ok(peer.token !== host.token && peer.device_id !== host.deviceId)
  const record = { endpoint: f.base, account: u.name, accountId: host.accountId,
    scope: host.scope, token: peer.token, deviceId: peer.device_id }
  assert.equal(await identity(record), host.accountId)
  devices.set(B.publicKey, record)
  await count(5)
  assert.equal(await run(read(B.publicKey))(B), 1)
  const [lost, kept] = hostFirst ? [A, B] : [B, A]
  await u.revoke(devices.get(lost.publicKey).deviceId)
  await count(4)
  await assert.rejects(run(read(lost.publicKey))(lost), /Journal access denied/)
  assert.equal(await run(read(kept.publicKey))(kept), 1)
  if (hostFirst) await assert.rejects(readConnected(home, "projects"), /Journal access denied/)
  else assert.equal((await readConnected(home, "projects")).projects.length, 1)
  await u.revoke(devices.get(kept.publicKey).deviceId)
  await count(3)
  assert.deepEqual(f.counts(), before)
})
```

</details>
