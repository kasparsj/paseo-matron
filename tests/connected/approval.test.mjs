import test from "node:test"
import assert from "node:assert/strict"
import { randomUUID, subtle } from "node:crypto"
import { createApproval, firstProjects, logout } from "../../client/approval.ts"
import { createViewer } from "../../client/proof.ts"
import contribute from "../../index.server.ts"
import { backend, binding, select } from "../../server/backend.ts"
import { connect, switchStandalone } from "../../server/connected.ts"
import { openDatabase } from "../../server/database.ts"
import { Journal } from "../../server/journal.ts"
import { setupMessage, switchRpc } from "../../shared/switch.ts"
import { firstMessage } from "../../shared/viewer.ts"
import { fixture, intake } from "../fixture.mjs"
import { journalFixture } from "./fixture.mjs"
import { audit, check, confirm, enroll, pair, review, signer } from "./approval.mjs"

const denied = { state: "denied" }
const refused = { state: "error", reason: "denied" }
const cancel = ({ ticket }) => ({ action: "cancel", ticket })

// Use the real server contribution. Only host discovery and RPC transport are substitutes.
async function setup(t) {
  let close
  t.after(() => close?.())
  const local = fixture(t)
  const { home, journal, owner } = local
  journal.create(owner, intake)
  const f = await journalFixture(t)
  const observed = audit(f)
  const initial = f.counts()
  const target = { serverId: owner.serverId, localScope: backend(home).scope, endpoint: f.base, account: f.alice.name }
  const paseo = { hosts: { list: async () => ({ self: { serverId: owner.serverId } }) } }
  const handlers = new Map()
  function start() {
    const previous = process.env.PASEO_HOME
    process.env.PASEO_HOME = home
    try {
      handlers.clear()
      close = contribute({ handle: (rpc, run) => handlers.set(rpc.name, run), addHook() {} })
    } finally {
      if (previous === undefined) delete process.env.PASEO_HOME
      else process.env.PASEO_HOME = previous
    }
  }
  start()
  async function send(rpc, input) {
    assert.ok(handlers.has(rpc.name), "Missing registered handler " + rpc.name)
    const result = await handlers.get(rpc.name)(rpc.input.parse(input), { paseo })
    observed.redacted(result)
    return rpc.output.parse(result)
  }
  const a = await signer(send, target)
  const b = await signer(send, target)
  async function commit() {
    const verified = await review(a, f.alice)
    const result = await a.act(confirm(verified))
    assert.equal(result.state, "changed")
    assert.equal(result.first.scope, backend(home).scope)
    assert.equal(result.first.deviceId, verified.source.deviceId)
    return result.first
  }
  return { ...local, ...f, ...observed, initial, a, b, send, target, commit,
    restart: async () => { await close(); start() } }
}

// Pause precisely at a real Journal response. Always release it, even on assertion failure.
async function during(f, path, run, change) {
  const held = Promise.withResolvers()
  function intercept(req, res) {
    if (req.url !== path) return
    f.http.off("request", intercept)
    const end = res.end.bind(res)
    res.end = (...args) => {
      held.resolve(() => end(...args))
      return res
    }
  }
  f.http.prependListener("request", intercept)
  const result = run()
  const release = await Promise.race([held.promise, result.then(() => assert.fail("Did not reach " + path))])
  try { await change() } finally { release() }
  return result
}

test("setup binds host, key, ticket, operation and review before any protected action", async t => {
  const f = await setup(t)
  const { a, b, alice, traffic, target } = f
  for (const change of [{ serverId: "elsewhere" }, { localScope: randomUUID() },
    { endpoint: "https://EXAMPLE.com" }, { publicKey: "04" + "0".repeat(128) }])
    assert.deepEqual(await a.challenge({ ...pair, ...change }), refused)
  for (const change of [{ account: "Alice" }, { endpoint: "https://example.com" },
    { publicKey: b.publicKey }, { serverId: "other" }, { localScope: randomUUID() }]) {
    const { challenge } = await a.challenge(pair)
    const bytes = setupMessage(a.intent({ ...pair, ...change }), challenge)
    assert.deepEqual(await a.setup(await a.proof(challenge, bytes)), refused)
  }
  for (const change of [{ pluginInstance: randomUUID() }, { expiresAt: 1 }, { nonce: "0".repeat(64) }]) {
    const { challenge } = await a.challenge(pair)
    const bytes = setupMessage(a.intent(pair), { ...challenge, ...change })
    assert.deepEqual(await a.setup(await a.proof(challenge, bytes)), refused)
  }
  const [proof, rival] = await Promise.all([a.prepare(pair), a.prepare(pair)])
  assert.deepEqual(await b.first(proof), denied)
  assert.deepEqual(traffic, [])
  const starts = await Promise.all([a.setup(proof), b.setup(proof), a.setup(rival)])
  assert.deepEqual(starts.map(r => r.state).sort(), ["error", "error", "pairing"])
  const pending = starts.find(r => r.state === "pairing")
  assert.deepEqual(traffic, ["POST /pair/start"])
  assert.deepEqual(await b.challenge(check(pending)), refused)
  const { challenge } = await a.challenge(check(pending))
  assert.deepEqual(await a.setup(await a.proof(challenge, setupMessage(a.intent(cancel(pending)), challenge))), refused)
  assert.deepEqual(await a.challenge({ ...check(pending), ticket: "1".repeat(64) }), refused)
  assert.equal(traffic.length, 1)
  const checks = await Promise.all([a.prepare(check(pending)), a.prepare(check(pending))])
  const polls = await Promise.all(checks.map(a.setup))
  assert.deepEqual(polls.map(r => r.state).sort(), ["error", "pending"])
  assert.equal(traffic.length, 2)
  await alice.approve(pending.code)
  const verified = await a.act(check(pending))
  assert.equal(verified.state, "review")
  assert.notEqual(verified.ticket, pending.ticket)
  assert.deepEqual(backend(f.home), { mode: "standalone", scope: target.localScope })
  const before = traffic.length
  assert.deepEqual(await a.challenge(check(pending)), refused)
  for (const change of [{ accountId: f.bob.id }, { deviceId: verified.source.deviceId + 1 },
    { ticket: pending.ticket }, { publicKey: b.publicKey }, { account: f.bob.name }])
    assert.deepEqual(await a.challenge({ ...confirm(verified), ...change }), refused)
  assert.equal((await f.send(switchRpc, { action: "confirm", scope: target.localScope, ticket: verified.ticket })).state, "error")
  assert.equal(traffic.length, before)
  const late = await a.prepare(cancel(verified))
  const confirmProof = await a.prepare(confirm(verified))
  const result = await a.setup(confirmProof)
  assert.equal(result.state, "changed")
  assert.deepEqual(await a.setup(late), refused)
  assert.deepEqual(await b.setup(confirmProof), refused)
  assert.equal(backend(f.home).scope, result.first.scope)
  assert.deepEqual(f.counts(), f.initial)
})

test("first proof cannot be replaced by copied state, early viewer calls, changed fields or replay", async t => {
  const f = await setup(t)
  const { a, b, traffic } = f
  const first = await f.commit()
  traffic.length = 0
  for (const action of ["claim", "projects", "logout"])
    assert.deepEqual(await a.read(first, 1, action), denied)
  assert.deepEqual(await b.reserve({ ...first, scope: randomUUID() }), denied)
  for (const change of [{ session: randomUUID() }, { scope: randomUUID() }, { deviceId: first.deviceId + 1 },
    { accountId: f.bob.id }, { expiresAt: first.expiresAt + 1 }, { publicKey: b.publicKey }]) {
    const { challenge } = await a.reserve(first)
    const proof = await a.proof(challenge, firstMessage({ ...first, ...change }, challenge))
    assert.deepEqual(await a.first(proof), denied)
  }
  assert.deepEqual(await b.first(await b.open(first)), denied)
  const [one, two] = await Promise.all([a.open(first), a.open(first)])
  assert.deepEqual(await a.setup(one), refused)
  assert.deepEqual(traffic, [])
  const replies = await Promise.all([a.first(one), b.first(one), a.first(two)])
  assert.deepEqual(replies.map(r => r.state).sort(), ["denied", "denied", "ready"])
  assert.equal(traffic.filter(r => r === "GET /projects").length, 1)
  const ready = replies.find(r => r.state === "ready")
  assert.equal("expiresAt" in ready, false)
  assert.equal(ready.view.source.deviceId, first.deviceId)
  assert.deepEqual(ready.view.projects.map(p => p.id), [f.alice.project.id])
  traffic.length = 0
  assert.deepEqual(await b.first(one), denied)
  assert.deepEqual(await a.reserve(first), denied)
  assert.deepEqual(await a.read(first, 2, "claim"), denied)
  assert.deepEqual(await b.read(first, 2, "projects"), denied)
  const read = await a.request(first, 2, "project", f.alice.project.id)
  assert.deepEqual(await b.viewer({ ...read, id: f.bob.project.id }), denied)
  assert.deepEqual(traffic, [])
  const project = await a.viewer(read)
  assert.equal(project.state, "ready")
  assert.equal("expiresAt" in project, false)
  assert.deepEqual(project.view.questions.map(q => q.id), [f.question.id])
  assert.deepEqual(await a.viewer(read), denied)
  assert.deepEqual(f.counts(), f.initial)
})

test("setup deadlines expire but approved access survives overnight", async t => {
  const f = await setup(t)
  const { a, traffic } = f
  let now = Date.now()
  t.mock.method(Date, "now", () => now)
  const { challenge } = await a.challenge(pair)
  assert.equal(challenge.expiresAt, now + 60_000)
  now = challenge.expiresAt
  assert.deepEqual(await a.setup(await a.proof(challenge, setupMessage(a.intent(pair), challenge))), refused)
  assert.deepEqual(traffic, [])
  const pending = await a.act(pair)
  assert.equal(pending.expiresAt, now + 600_000)
  now = pending.expiresAt - 1
  assert.deepEqual(await a.act(check(pending)), { state: "pending" })
  const last = await a.challenge(check(pending))
  assert.equal(last.challenge.expiresAt, pending.expiresAt)
  now++
  assert.deepEqual(await a.challenge(check(pending)), refused)
  const verified = await review(a, f.alice)
  assert.equal(verified.expiresAt, now + 120_000)
  now = verified.expiresAt - 1
  const proof = await a.prepare(confirm(verified))
  now++
  assert.deepEqual(await a.setup(proof), refused)
  assert.equal(backend(f.home).mode, "standalone")
  const first = await f.commit()
  assert.equal(first.expiresAt, now + 900_000)
  const expired = await a.open(first)
  now += 60_000
  assert.deepEqual(await a.first(expired), denied)
  now = first.expiresAt - 1
  assert.equal((await a.reserve(first)).challenge.expiresAt, first.expiresAt)
  const result = await a.first(await a.open(first))
  assert.equal(result.state, "ready")
  assert.equal("expiresAt" in result, false)
  const counts = { ...f.pairs }
  now += 12 * 60 * 60 * 1000
  assert.equal((await a.read(first, 2, "projects")).state, "ready")
  assert.deepEqual(f.pairs, counts)
  traffic.length = 0
  assert.deepEqual(await a.reserve(first), denied)
  assert.deepEqual(await a.read(first, 3, "logout"), { state: "closed" })
  assert.deepEqual(await a.read(first, 4, "projects"), denied)
  assert.deepEqual(traffic, [])
  assert.deepEqual(f.counts(), f.initial)
})

test("an unopened reservation expires without a read or a replacement device", async t => {
  const f = await setup(t)
  const first = await f.commit()
  let now = first.expiresAt - 1
  t.mock.method(Date, "now", () => now)
  const proof = await f.a.open(first)
  now++
  f.traffic.length = 0
  assert.deepEqual(await f.a.first(proof), denied)
  assert.deepEqual(await f.a.reserve(first), denied)
  assert.deepEqual(await f.a.read(first, 1, "projects"), denied)
  assert.deepEqual(f.traffic, [])
  assert.deepEqual(f.pairs, { starts: 1, approvals: 1, claims: 1 })
  assert.equal(backend(f.home).scope, first.scope)
})

test("legacy tickets cannot poll or confirm a signed setup, even for the same account", async t => {
  const f = await setup(t)
  const { localScope: scope, endpoint, account } = f.target
  const pending = await f.send(switchRpc, { action: "pair", scope, endpoint, account })
  const signed = await f.a.act(pair)
  const before = f.traffic.length
  assert.deepEqual(await f.a.challenge(check(pending)), refused)
  assert.equal((await f.send(switchRpc, { scope, ...check(signed) })).state, "error")
  assert.equal(f.traffic.length, before)
  await f.alice.approve(pending.code)
  const legacy = await f.send(switchRpc, { scope, ...check(pending) })
  assert.equal(legacy.state, "review")
  assert.deepEqual(await f.a.challenge(confirm(legacy)), refused)
  assert.deepEqual(await f.a.act(cancel(signed)), { state: "canceled" })
  assert.equal(backend(f.home).mode, "standalone")
})

test("late verification, claim and final identity cannot undo signed cancellation", async t => {
  const f = await setup(t)
  const { a, alice, home } = f
  const wrong = await a.act(pair)
  await f.bob.approve(wrong.code)
  assert.deepEqual(await a.act(check(wrong)), { state: "error", reason: "account-mismatch" })
  const pending = await a.act(pair)
  const checkProof = await a.prepare(check(pending))
  const stop = await a.prepare(cancel(pending))
  const held = Promise.withResolvers()
  const resume = Promise.withResolvers()
  const verify = subtle.verify.bind(subtle)
  const delayed = t.mock.method(subtle, "verify", async (...args) => {
    held.resolve()
    await resume.promise
    return verify(...args)
  }, { times: 1 })
  const checking = a.setup(checkProof)
  await Promise.race([held.promise, checking.then(() => assert.fail("Expected verification"))])
  try {
    delayed.mock.restore()
    assert.deepEqual(await a.setup(stop), { state: "canceled" })
  } finally { resume.resolve() }
  assert.deepEqual(await checking, refused)
  for (const path of ["/pair/claim", "/me"]) {
    const step = path === "/me" ? await review(a, alice) : await a.act(pair)
    if (path === "/pair/claim") await alice.approve(step.code)
    const intent = path === "/me" ? confirm(step) : check(step)
    const proof = await a.prepare(intent)
    const result = await during(f, path, () => a.setup(proof), async () => {
      assert.deepEqual(await a.act(cancel(step)), { state: "canceled" })
    })
    assert.deepEqual(result, refused)
    assert.deepEqual(await a.setup(proof), refused)
    assert.equal(backend(home).mode, "standalone")
  }
  assert.ok(!f.traffic.includes("GET /projects"))
  assert.deepEqual(f.counts(), f.initial)
})

test("pending local work arriving during the final identity check prevents commitment", async t => {
  const f = await setup(t)
  const verified = await review(f.a, f.alice)
  const result = await during(f, "/me", () => f.a.act(confirm(verified)), () => {
    f.journal.update(f.owner, { num: 1, revision: 1, key: "hold", change: { kind: "reserve", role: "worker" } })
  })
  assert.deepEqual(result, { state: "error", reason: "pending-work" })
  const requests = f.traffic.length
  assert.deepEqual(await f.b.act(pair), result)
  assert.equal(f.traffic.length, requests)
  assert.equal(backend(f.home).mode, "standalone")
})

test("two reviewed devices race for one scope, only the winner can read", async t => {
  const f = await setup(t)
  const clients = [f.a, f.b]
  const reviews = await Promise.all(clients.map(a => review(a, f.alice)))
  const proofs = await Promise.all(clients.map((a, i) => a.prepare(confirm(reviews[i]))))
  const replies = await Promise.all(clients.map((a, i) => a.setup(proofs[i])))
  assert.deepEqual(replies.map(r => r.state).sort(), ["changed", "error"])
  const winner = replies.findIndex(r => r.state === "changed")
  const { first } = replies[winner]
  assert.equal(first.deviceId, reviews[winner].source.deviceId)
  assert.equal(first.deviceId, backend(f.home).deviceId)
  const loser = clients[1 - winner]
  assert.deepEqual(await loser.first(await loser.open(first)), denied)
  assert.deepEqual(await loser.setup(proofs[1 - winner]), refused)
  const a = clients[winner]
  assert.equal((await a.first(await a.open(first))).state, "ready")
  assert.equal(f.traffic.filter(r => r === "GET /projects").length, 1)
  assert.deepEqual(f.counts(), f.initial)
})

test("a concurrent CLI selection wins without granting either client a first session", async t => {
  const f = await setup(t)
  const { a, b, alice, home } = f
  const verified = await review(a, alice)
  const result = await during(f, "/me", () => a.act(confirm(verified)), async () => {
    await connect(home, f.base, alice.name, alice.approve, async () => true)
  })
  assert.equal(result.state, "error")
  const { scope } = backend(home)
  const unknown = { scope, session: randomUUID() }
  f.traffic.length = 0
  for (const client of [a, b]) {
    assert.deepEqual(await client.challenge(pair), refused)
    assert.deepEqual(await client.reserve(unknown), denied)
    assert.deepEqual(await client.read(unknown, 1, "projects"), denied)
  }
  assert.deepEqual(f.traffic, [])
  const peer = await enroll(b, scope, alice)
  assert.notEqual(peer.deviceId, backend(home).deviceId)
  assert.deepEqual(f.pairs, { starts: 3, approvals: 3, claims: 3 })
  assert.deepEqual(f.counts(), f.initial)
})

test("restart drops proofs and sessions without changing the selected device", async t => {
  const f = await setup(t)
  const { a, b, alice } = f
  const old = await a.prepare(pair)
  await f.restart()
  assert.deepEqual(await a.setup(old), refused)
  const verified = await review(a, alice)
  const proof = await a.prepare(confirm(verified))
  const { first } = await a.setup(proof)
  assert.deepEqual(await a.setup(proof), refused)
  assert.deepEqual(await b.first(await b.open(first)), denied)
  const request = await a.open(first)
  assert.equal((await a.first(request)).state, "ready")
  assert.deepEqual(await a.first(request), denied)
  await f.restart()
  assert.deepEqual(await a.read(first, 2, "projects"), denied)
  assert.deepEqual(await a.reserve(first), denied)
  assert.deepEqual(f.pairs, { starts: 1, approvals: 1, claims: 1 })
  assert.equal(backend(f.home).scope, first.scope)
  const peer = await enroll(b, first.scope, alice)
  assert.notEqual(peer.deviceId, first.deviceId)
  assert.deepEqual(f.counts(), f.initial)
})

for (const lost of ["changed", "ready"]) {
  test("client loses the " + lost + " reply and cannot reuse the handoff or pair silently", async t => {
    const f = await setup(t)
    const approval = createApproval()
    t.after(approval.close)
    // Drop a real reply after the operation has completed on the server.
    const drop = send => async input => {
      const reply = await send(input)
      if (reply.state === lost) throw Error("Lost reply")
      return reply
    }
    const op = approval.begin(f.target, await createViewer(), drop(f.a.setup))
    const pending = await op.run("pair")
    await f.alice.approve(pending.code)
    assert.equal((await op.run("check")).state, "review")
    if (lost === "changed") {
      await assert.rejects(op.run("confirm"))
    } else {
      const result = await op.run("confirm")
      const saved = approval.take(f.target.serverId, result.scope)
      assert.ok(saved)
      await assert.rejects(firstProjects(saved, drop(f.a.first), () => true), /Lost reply/)
    }
    const selected = backend(f.home)
    assert.equal(selected.mode, "connected")
    assert.equal(approval.take(f.target.serverId, selected.scope), undefined)
    assert.equal(f.traffic.filter(r => r === "GET /projects").length, lost === "changed" ? 0 : 1)
    assert.deepEqual(f.pairs, { starts: 1, approvals: 1, claims: 1 })
    assert.deepEqual(f.counts(), f.initial)
  })
}

test("a dropped Journal response discards first access even after service recovery", async t => {
  const f = await setup(t)
  const first = await f.commit()
  function offline(req, res) {
    if (req.url !== "/projects") return
    f.http.off("request", offline)
    res.destroy()
  }
  f.http.prependListener("request", offline)
  const proof = await f.a.open(first)
  assert.deepEqual(await f.a.first(proof), denied)
  assert.deepEqual(await f.a.first(proof), denied)
  assert.deepEqual(await f.a.reserve(first), denied)
  assert.deepEqual(await f.a.read(first, 2, "projects"), denied)
  assert.deepEqual(f.pairs, { starts: 1, approvals: 1, claims: 1 })
  await enroll(f.b, first.scope, f.alice)
  assert.deepEqual(f.counts(), f.initial)
})

test("logout that overtakes an outstanding read closes the viewer after the read settles", async t => {
  const f = await setup(t)
  const { scope } = await f.commit()
  const viewer = await createViewer()
  const pending = await f.a.viewer({ action: "start", scope, publicKey: viewer.publicKey })
  await f.alice.approve(pending.code)
  const { session } = pending
  const signed = async (seq, action) => ({
    action, seq, scope, session, signature: await viewer.sign(scope, session, seq, action),
  })
  assert.equal((await f.a.viewer(await signed(1, "claim"))).state, "ready")
  const read = await signed(2, "projects")
  const settled = Promise.withResolvers()
  const first = Promise.withResolvers()
  const attempts = []
  const closing = logout({ viewer, id: session, seq: 2, reading: settled.promise }, scope, async input => {
    const reply = await f.a.viewer(input)
    attempts.push({ input, state: reply.state })
    first.resolve()
    return reply
  })
  await Promise.race([first.promise, closing.then(() => assert.fail("Missing logout"))])
  assert.equal(attempts[0].state, "denied")
  assert.equal((await f.a.viewer(read)).state, "ready")
  settled.resolve()
  await closing
  assert.deepEqual(attempts.map(a => a.state), ["denied", "closed"])
  assert.deepEqual(attempts[0].input, attempts[1].input)
  assert.deepEqual(await f.a.viewer(await signed(3, "projects")), denied)
})

for (const event of ["disconnect", "revocation", "replacement", "expiry", "logout"]) {
  test("a held projects result is discarded on " + event, async t => {
    const f = await setup(t)
    const { a, home, alice } = f
    const saved = f.journal.dashboard()
    const first = await f.commit()
    const proof = await a.open(first)
    if (event === "logout") assert.equal((await a.first(proof)).state, "ready")
    const read = () => event === "logout" ? a.read(first, 2, "projects") : a.first(proof)
    const result = await during(f, "/projects", read, async () => {
      if (event === "disconnect") switchStandalone(home)
      if (event === "revocation") await alice.revoke(first.deviceId)
      if (event === "expiry") t.mock.method(Date, "now", () => first.expiresAt)
      if (event === "logout") assert.deepEqual(await a.read(first, 3, "logout"), { state: "closed" })
      if (event === "replacement") {
        // A different, valid same-account binding under the same public scope.
        const { pair_code, poll_token } = await f.call(null, "/pair/start", {})
        await alice.approve(pair_code)
        const claim = await f.call(null, "/pair/claim", { poll_token })
        const next = { ...backend(home), deviceId: claim.device_id, token: claim.token }
        select(home, first.scope, { ...next, binding: binding(next) })
      }
    })
    assert.deepEqual(result, denied)
    f.traffic.length = 0
    assert.deepEqual(await a.first(proof), denied)
    assert.deepEqual(await a.read(first, 2, "projects"), denied)
    assert.deepEqual(f.traffic, [])
    assert.deepEqual(f.counts(), f.initial)
    if (event === "disconnect") {
      const db = openDatabase(home)
      try { assert.deepEqual(new Journal(db).dashboard(), saved) } finally { db.close() }
    }
  })
}

test("the client drops an expired pairing before polling and accepts a fresh attempt", async t => {
  const f = await setup(t)
  const approval = createApproval()
  t.after(approval.close)
  let now = Date.now()
  t.mock.method(Date, "now", () => now)
  let calls = 0
  const start = async () => approval.begin(f.target, await createViewer(), input => {
    calls++
    return f.a.setup(input)
  })
  const attempt = await start()
  const pending = await attempt.run("pair")
  assert.equal(pending.state, "pairing")
  now = pending.expiresAt
  const next = calls
  await assert.rejects(attempt.run("check"), /Setup failed/)
  assert.equal(calls, next)
  assert.equal((await (await start()).run("pair")).state, "pairing")
  assert.deepEqual(f.pairs, { starts: 2, approvals: 0, claims: 0 })
})
