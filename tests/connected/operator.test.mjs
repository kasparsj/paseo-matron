import test from "node:test"
import assert from "node:assert/strict"
import { setTimeout as delay } from "node:timers/promises"
import { fixture, intake } from "../fixture.mjs"
import { journalFixture, server } from "./fixture.mjs"
import { connect, readConnected, status, switchStandalone } from "../../server/connected.ts"
import { answer, execute, grant, review } from "../../server/actions.ts"
import { openDatabase } from "../../server/database.ts"
import { Journal } from "../../server/journal.ts"
import { toolsFor } from "../../server/tools.ts"

const confirm = async () => true
const ids = rows => rows.map(row => row.id).sort()

// Hold an actual response from the loopback Journal. Native writes use the original routes.
function interrupt(http, path, drop = false) {
  const { promise, resolve } = Promise.withResolvers()
  function intercept(req, res) {
    if (req.url !== path || req.method !== "GET") return
    http.off("request", intercept)
    const end = res.end.bind(res)
    res.end = (...args) => {
      if (drop) res.destroy()
      resolve(() => end(...args))
      return res
    }
  }
  http.prependListener("request", intercept)
  return promise
}

test("operator reads, interrupted refresh, native changes and revoked access", async t => {
  const { home } = fixture(t)
  const f = await journalFixture(t)
  const { alice, bob, second, question, milestone } = f
  const initial = f.counts()
  const source = await connect(home, f.base, alice.name, alice.approve, confirm)
  assert.equal(source.accountId, alice.id)
  assert.equal(source.endpoint, f.base)
  const list = await readConnected(home, "projects")
  assert.deepEqual(list.source, source)
  assert.deepEqual(ids(list.projects), [alice.project.id])
  const project = () => readConnected(home, "project", alice.project.id)
  const mission = () => readConnected(home, "mission", alice.mission.id)
  const view = await project()
  const first = await mission()
  assert.equal(view.project.id, alice.project.id)
  assert.deepEqual(ids(view.missions), ids([alice.mission, second]))
  assert.deepEqual(first.conversations.map(c => c.id), [alice.convo])
  for (const result of [view, first]) {
    assert.deepEqual(ids(result.questions), [question.id])
    assert.deepEqual(ids(result.milestones), [milestone.id])
    assert.equal(result.scope, list.scope)
    assert.ok(Date.parse(result.refreshedAt))
    assert.doesNotMatch(JSON.stringify(result), /hidden|private-box|bob|[a-f0-9]{64}/i)
  }
  for (const id of [f.hidden.id, bob.project.id])
    await assert.rejects(readConnected(home, "project", id), /Record unavailable/)
  for (const id of [f.secret.id, bob.mission.id])
    await assert.rejects(readConnected(home, "mission", id), /Record unavailable/)
  assert.deepEqual(f.counts(), initial)

  await f.answer()
  const answered = f.counts()
  const after = await project()
  assert.deepEqual(after.questions, [])
  assert.equal(after.project.id, alice.project.id)
  assert.deepEqual(ids(after.missions), ids(view.missions))
  assert.deepEqual(after.milestones, view.milestones)
  assert.deepEqual((await mission()).questions, [])
  interrupt(f.http, "/missions/" + alice.mission.id, true)
  await assert.rejects(mission(), /Journal unavailable/)
  assert.equal(status(home).mode, "connected")
  assert.deepEqual(f.counts(), answered)

  await f.edit()
  const survivor = await f.merge()
  const merged = f.counts()
  const moved = await project()
  assert.equal(moved.mergedFrom.id, alice.project.id)
  assert.equal(moved.project.id, survivor.id)
  assert.deepEqual(ids(moved.missions), ids(view.missions))
  assert.equal((await mission()).mission.status, "Native edit")
  await alice.revoke(source.deviceId)
  await assert.rejects(project(), /access denied/)
  assert.equal(status(home).mode, "connected")
  assert.throws(() => openDatabase(home), /unavailable/)
  assert.equal((await f.call(alice.token, "/coordinator")).convo_id, alice.convo)
  assert.deepEqual(f.counts(), merged)
})

test("late replies, stale tools and grants cannot cross backend or account changes", async t => {
  const { home, journal, owner } = fixture(t)
  const f = await journalFixture(t)
  const initial = f.counts()
  journal.create(owner, intake)
  answer(journal, review(journal, 1), "approve", "worker")
  const local = journal.dashboard()
  const history = journal.history(owner, 1)
  const token = grant(journal, review(journal, 1), "dispatch")
  const tool = toolsFor(journal, { ...owner, purpose: "interactive" }).find(x => x.name === "mission_update")
  const stale = () => tool.execute({
    num: 2, key: "late", revision: 1, change: { kind: "title", title: "Late" },
  }, { agent: { ...owner, id: owner.agentId } })
  const { alice, bob } = f
  assert.equal(local.projects[0].missions[1].num, alice.mission.num)
  await connect(home, f.base, alice.name, alice.approve, confirm)
  await assert.rejects(stale(), /backend changed/)
  const old = status(home)
  const held = interrupt(f.http, "/projects")
  const late = readConnected(home, "projects")
  const release = await Promise.race([held, late.then(() => assert.fail("Response not held"))])
  try {
    switchStandalone(home)
    await connect(home, f.base, bob.name, bob.approve, confirm)
    const current = await readConnected(home, "projects")
    assert.notEqual(current.scope, old.scope)
    assert.deepEqual(ids(current.projects), [bob.project.id])
  } finally {
    release()
  }
  await assert.rejects(late, /backend changed/)
  switchStandalone(home)
  await assert.rejects(stale(), /backend changed/)
  const restored = new Journal(openDatabase(home))
  t.after(() => restored.db.close())
  await assert.rejects(execute(restored, {}, token), /grant/)
  assert.deepEqual(restored.dashboard(), local)
  assert.deepEqual(restored.history(owner, 1), history)
  assert.deepEqual(restored.owner(), owner)
  assert.deepEqual(status(home).pending, [])
  assert.deepEqual(f.counts(), initial)
})

test("expiry, cancellation, account mismatch and pending work preserve standalone selection", async t => {
  const { home, journal, owner } = fixture(t)
  const { base, client, call } = await server(t, 1200)
  const user = await client("operator")
  await assert.rejects(connect(home, base, user.name, async code => {
    await user.approve(code)
    await delay(1300)
  }, confirm), /expired/)
  await assert.rejects(connect(home, base, user.name, user.approve, async () => false), /Canceled/)
  await assert.rejects(connect(home, base, "wrong", user.approve, confirm), /account mismatch/)
  const devices = (await call(user.token, "/devices")).devices.filter(d => d.kind === "agent")
  t.diagnostic("Unselected devices after cancellation and mismatch: " + devices.length)
  for (const device of devices) await user.revoke(device.device_id)
  journal.create(owner, intake)
  journal.update(owner, { num: 1, revision: 1, key: "held", change: { kind: "reserve", role: "worker" } })
  const before = status(home)
  assert.equal(before.mode, "standalone")
  assert.equal(before.pending.length, 1)
  await assert.rejects(connect(home, base, user.name, user.approve, confirm), /pending/)
  assert.deepEqual(status(home), before)
})

test("revocation invalidates a successful response still in flight after a denied read", async t => {
  const { home } = fixture(t)
  const f = await journalFixture(t)
  const source = await connect(home, f.base, f.alice.name, f.alice.approve, confirm)
  const held = interrupt(f.http, "/projects")
  const late = readConnected(home, "projects")
  const release = await Promise.race([held, late.then(() => assert.fail("Response not held"))])
  try {
    await f.alice.revoke(source.deviceId)
    await assert.rejects(readConnected(home, "projects"), /access denied/)
  } finally {
    release()
  }
  await assert.rejects(late, /access denied|backend changed/)
  assert.equal(status(home).mode, "connected")
})
