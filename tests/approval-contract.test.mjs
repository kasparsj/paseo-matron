import test from "node:test"
import assert from "node:assert/strict"
import { randomBytes, randomUUID, subtle } from "node:crypto"
import { createApproval } from "../client/approval.ts"
import {
  challengeLifetimeMs, handoffLifetimeMs, setupMessage, setupRpc, switchRpc,
} from "../shared/switch.ts"
import { firstMessage, firstViewerRpc, message, viewerRpc } from "../shared/viewer.ts"

const algorithm = { name: "ECDSA", hash: "SHA-256" }
const curve = { name: "ECDSA", namedCurve: "P-256" }
const hex = bytes => Buffer.from(bytes).toString("hex")
const nonce = () => hex(randomBytes(32))
async function client() {
  const keys = await subtle.generateKey(curve, false, ["sign", "verify"])
  assert.equal(keys.privateKey.extractable, false)
  return {
    publicKey: hex(await subtle.exportKey("raw", keys.publicKey)),
    async sign(text) {
      return hex(await subtle.sign(algorithm, keys.privateKey, new TextEncoder().encode(text)))
    },
  }
}
const a = await client(), b = await client()
const pinned = await subtle.importKey("raw", Buffer.from(a.publicKey, "hex"), curve, false, ["verify"])
const valid = (text, signature) => subtle.verify(algorithm, pinned, Buffer.from(signature, "hex"), Buffer.from(text))

const now = 1_800_000_000_000
const pluginInstance = randomUUID()
const issue = () => ({ pluginInstance, nonce: nonce(), expiresAt: now + challengeLifetimeMs })
const target = {
  serverId: "host-a", localScope: "default", endpoint: "https://fixture.invalid",
  account: 'Māra "A"', publicKey: a.publicKey,
}
const pair = { ...target, action: "pair" }
const check = { ...target, action: "check", ticket: nonce() }
const cancel = { ...check, action: "cancel" }
const ids = { accountId: 7, deviceId: 9 }
const confirm = { ...target, action: "confirm", ticket: nonce(), ...ids }
const source = { endpoint: target.endpoint, account: target.account, ...ids }
const first = {
  ...target, ...ids, pluginInstance, scope: randomUUID(), session: randomUUID(), expiresAt: now + handoffLifetimeMs,
}
const changed = { state: "changed", mode: "connected", first }
const open = { action: "challenge", scope: first.scope, session: first.session }
const proof = (c, signature) => ({ action: "prove", nonce: c.nonce, signature })
const ready = {
  state: "ready",
  view: { scope: first.scope, source, kind: "projects", projects: [], refreshedAt: new Date(now).toISOString() },
}
function rejects(schema, ...rows) {
  for (const row of rows) assert.equal(schema.safeParse(row).success, false)
}

test("strict setup and first-view exchanges leave the old RPCs separate", async () => {
  assert.equal(setupRpc.name, "journal.setup")
  assert.equal(firstViewerRpc.name, "viewer.first")
  assert.equal(challengeLifetimeMs, 60_000)
  assert.equal(handoffLifetimeMs, 900_000)
  for (const intent of [pair, check, cancel, confirm]) {
    const { intent: parsed } = setupRpc.input.parse({ action: "challenge", intent })
    const { challenge } = setupRpc.output.parse({ state: "challenge", challenge: issue() })
    const text = setupMessage(parsed, challenge)
    const request = setupRpc.input.parse(proof(challenge, await a.sign(text)))
    assert.ok(await valid(text, request.signature))
    rejects(switchRpc.input, request)
  }
  setupRpc.output.parse({ state: "pairing", code: "ABCD-1234", ticket: check.ticket, expiresAt: now + 600_000 })
  setupRpc.output.parse({ state: "pending" })
  setupRpc.output.parse({ state: "review", source, ticket: confirm.ticket, expiresAt: now + 120_000 })
  setupRpc.output.parse({ state: "canceled" })
  setupRpc.output.parse({ state: "error", reason: "denied" })
  const handoff = setupRpc.output.parse(changed)
  firstViewerRpc.input.parse(open)
  const { challenge } = firstViewerRpc.output.parse({ state: "challenge", challenge: issue() })
  const text = firstMessage(handoff.first, challenge)
  const request = firstViewerRpc.input.parse(proof(challenge, await a.sign(text)))
  assert.ok(await valid(text, request.signature))
  firstViewerRpc.output.parse(ready)
  firstViewerRpc.output.parse({ state: "denied" })
  rejects(viewerRpc.input, request, open)
  const legacy = { action: "confirm", scope: "default", ticket: confirm.ticket }
  switchRpc.input.parse(legacy)
  rejects(setupRpc.input, legacy)
  viewerRpc.input.parse({ action: "start", scope: first.scope, publicKey: b.publicKey })
})

test("no unsigned proof, extra authority, malformed target or secret fields on the wire", () => {
  const c = issue()
  for (const rpc of [setupRpc, firstViewerRpc]) {
    rejects(rpc.input, { action: "prove", nonce: c.nonce }, proof(c, "ab"),
      { ...proof(c, "a".repeat(128)), publicKey: b.publicKey }, { ticket: check.ticket })
    rejects(rpc.output, { state: "challenge", challenge: { ...c, nonce: "short" } },
      { state: "challenge", challenge: { ...c, poll_token: nonce() } })
  }
  for (const intent of [
    { ...pair, ticket: check.ticket }, { ...pair, endpoint: "https://user@fixture.invalid" },
    { ...pair, endpoint: "https://fixture.invalid/path" }, { ...pair, endpoint: "http://fixture.invalid" },
    { ...pair, account: " " }, { ...pair, publicKey: "02" + a.publicKey.slice(2) },
    { ...check, ticket: "short" }, { ...confirm, deviceId: 0 }, { ...confirm, accountId: undefined },
    { ...pair, action: "claim" },
  ]) rejects(setupRpc.input, { action: "challenge", intent })
  rejects(setupRpc.output, { ...changed, first: { ...first, localScope: first.scope } },
    { ...changed, first: { ...first, token: nonce() } }, { state: "error", message: nonce() },
    { state: "pairing", ticket: check.ticket, expiresAt: now, code: "ABCD-1234", poll_token: nonce() },
    { state: "review", ticket: confirm.ticket, expiresAt: now, source: { ...source, token: nonce() } }, ready)
  rejects(firstViewerRpc.input, { ...open, publicKey: b.publicKey }, { ...open, ticket: confirm.ticket },
    { ...open, scope: "default" }, { action: "challenge", scope: first.scope })
  rejects(firstViewerRpc.output, { ...ready, view: { ...ready.view, token: nonce() } }, changed)
})

test("canonical UTF-8 setup vectors bind the operation, host, review and initiating key", async () => {
  const c = issue()
  for (const intent of [pair, check, cancel, confirm]) {
    const shuffled = Object.fromEntries(Object.entries(intent).reverse())
    assert.equal(setupMessage(shuffled, c), JSON.stringify([
      "paseo-matron/setup/v1", "host-a", pluginInstance, "default", "https://fixture.invalid",
      'Māra "A"', a.publicKey, intent.action, intent.ticket ?? null, intent.accountId ?? null,
      intent.deviceId ?? null, c.nonce, now + 60_000,
    ]))
  }
  const text = setupMessage(confirm, c)
  const sig = await a.sign(text)
  assert.equal(await valid(text, await b.sign(text)), false)
  for (const patch of [
    { serverId: "other" }, { localScope: randomUUID() }, { endpoint: "https://other.invalid" },
    { account: "other" }, { publicKey: b.publicKey }, { ticket: check.ticket }, { accountId: 8 }, { deviceId: 10 },
  ]) assert.equal(await valid(setupMessage({ ...confirm, ...patch }, c), sig), false)
  for (const patch of [{ pluginInstance: randomUUID() }, { nonce: nonce() }, { expiresAt: c.expiresAt + 1 }])
    assert.equal(await valid(setupMessage(confirm, { ...c, ...patch }), sig), false)
  assert.equal(await valid(setupMessage(cancel, c), await a.sign(setupMessage(check, c))), false)
  assert.equal(await valid(firstMessage(first, c), sig), false)
})

test("first projects signature covers both scopes and session, then v1 binds counter and record", async () => {
  const c = issue()
  const text = firstMessage(first, c)
  assert.equal(text, JSON.stringify([
    "paseo-matron/viewer/first/v1", "host-a", pluginInstance, "default", first.scope,
    target.endpoint, target.account, 7, 9, a.publicKey, first.session, now + 900_000,
    1, "projects", null, c.nonce, now + 60_000,
  ]))
  const sig = await a.sign(text)
  assert.equal(await valid(text, await b.sign(text)), false)
  for (const patch of [
    { serverId: "other" }, { localScope: randomUUID() }, { scope: randomUUID() }, { session: randomUUID() },
    { endpoint: "https://other.invalid" }, { account: "other" }, { accountId: 8 }, { deviceId: 10 },
    { publicKey: b.publicKey }, { expiresAt: first.expiresAt + 1 },
  ]) assert.equal(await valid(firstMessage({ ...first, ...patch }, c), sig), false)
  assert.throws(() => firstMessage(first, { ...c, pluginInstance: randomUUID() }))
  assert.throws(() => firstMessage(first, { ...c, expiresAt: first.expiresAt + 1 }))
  for (const patch of [{ nonce: nonce() }, { expiresAt: c.expiresAt - 1 }])
    assert.equal(await valid(firstMessage(first, { ...c, ...patch }), sig), false)
  assert.equal(await valid(message(first.scope, first.session, 1, "projects"), sig), false)
  const read = (seq, id) => message(first.scope, first.session, seq, "mission", id)
  const id = "ms_0000000000000001"
  const next = await a.sign(read(2, id))
  assert.ok(await valid(read(2, id), next))
  assert.equal(await valid(read(3, id), next), false)
  assert.equal(await valid(read(2, "ms_0000000000000002"), next), false)
})

// Test-only oracle for one outstanding operation. Several challenges may compete
// for the same slot. Step 2 must repeat these vectors against actual handlers.
function slot(scope, deadline, format) {
  const outstanding = new Map()
  return {
    scope, time: now,
    async prepare(signer = a) {
      const c = issue()
      c.expiresAt = Math.min(c.expiresAt, deadline)
      const text = format(c)
      outstanding.set(c.nonce, { text, expiresAt: c.expiresAt })
      return proof(c, await signer.sign(text))
    },
    invalidate() { outstanding.clear() },
    async consume(request) {
      const entry = outstanding.get(request.nonce)
      if (!entry || !await valid(entry.text, request.signature)) return false
      if (outstanding.get(request.nonce) !== entry || this.scope !== scope ||
          this.time >= entry.expiresAt || this.time >= deadline) return false
      outstanding.clear()
      return true
    },
  }
}

test("model rejects expired, canceled and stale operations even during signature verification", async () => {
  for (const [scope, deadline, format] of [
    [target.localScope, now + 60_000, c => setupMessage(pair, c)],
    [target.localScope, now + 600_000, c => setupMessage(check, c)],
    [target.localScope, now + 120_000, c => setupMessage(confirm, c)],
    [first.scope, first.expiresAt, c => firstMessage(first, c)],
  ]) {
    for (const stop of [
      op => { op.time = now + challengeLifetimeMs },
      op => { op.time = deadline },
      op => { op.scope = randomUUID() },
      op => op.invalidate(),
    ]) {
      const op = slot(scope, deadline, format)
      const result = op.consume(await op.prepare())
      stop(op)
      assert.equal(await result, false)
    }
  }
})

test("model permits at most one winner across duplicate proofs and competing challenges", async () => {
  for (const [scope, deadline, format] of [
    [target.localScope, now + 120_000, c => setupMessage(confirm, c)],
    [first.scope, first.expiresAt, c => firstMessage(first, c)],
  ]) {
    const op = slot(scope, deadline, format)
    assert.equal(await op.consume(await op.prepare(b)), false)
    const one = await op.prepare(), two = await op.prepare()
    assert.equal(await op.consume({ ...one, signature: two.signature }), false)
    const results = await Promise.all([op.consume(one), op.consume(one), op.consume(two)])
    assert.equal(results.filter(Boolean).length, 1)
    assert.equal(await op.consume(one), false)
    assert.equal(await op.consume(two), false)
  }
})

test("dashboard navigation retains a session only for the same loaded client, host and scope", () => {
  const approval = createApproval()
  const session = { viewer: a, id: first.session, seq: 4, source }
  const park = () => approval.park(target.serverId, first.scope, session)
  const resume = () => approval.resume(target.serverId, first.scope)
  park()
  assert.equal(createApproval().resume(target.serverId, first.scope), undefined)
  assert.equal(resume(), session)
  assert.equal(resume(), undefined)
  park()
  assert.equal(approval.resume("host-b", first.scope), undefined)
  assert.equal(resume(), undefined)
  park()
  approval.observe(target.serverId, randomUUID())
  assert.equal(resume(), undefined)
  park()
  approval.close()
  assert.equal(resume(), undefined)
})

test("failed access during navigation invalidates a parked or resuming viewer", () => {
  const approval = createApproval()
  for (const resumed of [false, true]) {
    const session = { viewer: a, id: first.session, seq: 4, source }
    approval.park(target.serverId, first.scope, session)
    if (resumed) assert.equal(approval.resume(target.serverId, first.scope), session)
    approval.invalidate(session)
    assert.equal(session.source, undefined)
    assert.equal(approval.resume(target.serverId, first.scope), undefined)
  }
})
