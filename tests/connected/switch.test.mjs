import test from "node:test"
import assert from "node:assert/strict"
import { backend } from "../../server/backend.ts"
import { readConnected } from "../../server/connected.ts"
import { switches } from "../../server/switch.ts"
import { switchRpc } from "../../shared/switch.ts"
import { fixture, intake } from "../fixture.mjs"
import { server } from "./fixture.mjs"

async function setup(t) {
  const local = fixture(t)
  const { home, journal, owner } = local
  journal.create(owner, intake)
  const remote = await server(t)
  const alice = await remote.client("alice")
  const api = switches(home)
  t.after(api.close)
  const send = async input => switchRpc.output.parse(await api.handle(switchRpc.input.parse(input)))
  const { scope } = backend(home)
  const start = () => send({ scope, action: "pair", endpoint: remote.base, account: alice.name })
  const request = (action, ticket) => send({ scope, action, ticket })
  return { ...local, remote, alice, scope, send, start, request }
}

test("pair approval and review leave SQLite selected until explicit confirmation", async t => {
  const { home, remote, alice, scope, start, request, send } = await setup(t)
  const { project } = await remote.call(alice.token, "/projects", { title: "Native project" }, 201)
  const incomplete = await start()
  assert.equal(incomplete.state, "pairing")
  assert.equal((await request("confirm", incomplete.ticket)).state, "error")
  assert.deepEqual(backend(home), { mode: "standalone", scope })
  const pairing = await start()
  assert.equal(pairing.state, "pairing")
  assert.equal((await request("check", pairing.ticket)).state, "pending")
  await alice.approve(pairing.code)
  const review = await request("check", pairing.ticket)
  assert.equal(review.state, "review")
  assert.notEqual(review.ticket, pairing.ticket)
  assert.deepEqual(review.source, {
    endpoint: remote.base, account: alice.name, accountId: alice.id, deviceId: review.source.deviceId,
  })
  assert.deepEqual(backend(home), { mode: "standalone", scope })
  assert.equal((await request("confirm", pairing.ticket)).state, "error")

  const replies = await Promise.all([request("confirm", review.ticket), request("confirm", review.ticket)])
  assert.deepEqual(replies.map(result => result.state).sort(), ["changed", "error"])
  const connected = replies.find(result => result.state === "changed")
  assert.equal(connected.mode, "connected")
  assert.notEqual(connected.scope, scope)
  const view = await readConnected(home, "projects")
  assert.deepEqual(view.projects.map(p => p.id), [project.id])

  const preview = await send({ scope: connected.scope, action: "local" })
  assert.equal(preview.state, "local")
  assert.equal(backend(home).mode, "connected")
  assert.equal((await request("confirm", preview.ticket)).state, "error")
  const restored = await send({ scope: connected.scope, action: "confirm", ticket: preview.ticket })
  assert.equal(restored.state, "changed")
  assert.equal(restored.mode, "standalone")
  assert.equal((await send({ scope: connected.scope, action: "confirm", ticket: preview.ticket })).state, "error")
  assert.deepEqual(backend(home), { mode: "standalone", scope: restored.scope })
})

test("canceling a review or approving with the wrong Matron account preserves the selected backend", async t => {
  const { home, remote, alice, scope, start, request } = await setup(t)
  const bob = await remote.client("bob")
  const wrong = await start()
  assert.equal(wrong.state, "pairing")
  await bob.approve(wrong.code)
  assert.equal((await request("check", wrong.ticket)).state, "error")
  assert.deepEqual(backend(home), { mode: "standalone", scope })

  const pairing = await start()
  assert.equal(pairing.state, "pairing")
  await alice.approve(pairing.code)
  const review = await request("check", pairing.ticket)
  assert.equal(review.state, "review")
  assert.deepEqual(await request("cancel", review.ticket), { state: "canceled" })
  assert.equal((await request("confirm", review.ticket)).state, "error")
  assert.deepEqual(backend(home), { mode: "standalone", scope })
})

test("an expired review cannot switch the backend", async t => {
  const { home, alice, scope, start, request } = await setup(t)
  const pairing = await start()
  assert.equal(pairing.state, "pairing")
  await alice.approve(pairing.code)
  const review = await request("check", pairing.ticket)
  assert.equal(review.state, "review")
  t.mock.method(Date, "now", () => review.expiresAt + 1)
  assert.equal((await request("confirm", review.ticket)).state, "error")
  assert.deepEqual(backend(home), { mode: "standalone", scope })
})

test("pending standalone work blocks enrollment and is checked again at confirmation", async t => {
  const { home, journal, owner, alice, scope, start, request } = await setup(t)
  const pairing = await start()
  assert.equal(pairing.state, "pairing")
  await alice.approve(pairing.code)
  const review = await request("check", pairing.ticket)
  assert.equal(review.state, "review")
  journal.update(owner, { num: 1, revision: 1, key: "held", change: { kind: "reserve", role: "worker" } })
  const attempt = await request("confirm", review.ticket)
  assert.equal(attempt.state, "error")
  assert.match(attempt.message, /pending/i)
  const retry = await start()
  assert.equal(retry.state, "error")
  assert.match(retry.message, /pending/i)
  assert.deepEqual(backend(home), { mode: "standalone", scope })
})
