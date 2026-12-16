import assert from "node:assert/strict"
import test from "node:test"
import { setTimeout as delay } from "node:timers/promises"
import { journalFixture, server } from "./fixture.mjs"

test("approved but expired pairing cannot claim a device", async t => {
  const { call, client } = await server(t, 500)
  const user = await client("expiry")
  const pair = await call(null, "/pair/start", {})
  await user.approve(pair.pair_code)
  await delay(550)
  await call(null, "/pair/claim", { poll_token: pair.poll_token }, 404)
  assert.equal((await call(user.token, "/devices")).devices.length, 1)
})

test("paired readers see only their own ordinary records and follow native changes", async t => {
  const f = await journalFixture(t)
  const { call, alice, bob, hidden, secret, second, question, milestone } = f
  const initial = f.counts()
  t.diagnostic(JSON.stringify(initial))
  assert.equal(alice.project.num, bob.project.num)
  assert.equal(alice.mission.num, bob.mission.num)
  assert.notEqual(alice.project.id, bob.project.id)
  assert.notEqual(alice.mission.id, bob.mission.id)
  const project = "/projects/" + alice.project.id
  const mission = "/missions/" + alice.mission.id
  const ids = rows => rows.map(row => row.id).sort()
  const visible = ids([alice.mission, second])
  assert.deepEqual(ids((await call(alice.token, project)).missions), [...visible, secret.id].sort())
  assert.equal((await call(alice.token, "/projects/" + hidden.id)).project.id, hidden.id)
  const coordinator = async () => (await call(alice.token, "/coordinator")).convo_id
  assert.equal(await coordinator(), alice.convo)

  async function pair(user) {
    const start = await call(null, "/pair/start", {})
    await user.approve(start.pair_code)
    return call(null, "/pair/claim", { poll_token: start.poll_token })
  }
  const a = await pair(alice)
  const b = await pair(bob)
  for (const [reader, own, other] of [[a, alice, bob], [b, bob, alice]]) {
    assert.deepEqual(ids((await call(reader.token, "/projects")).projects), [own.project.id])
    assert.equal((await call(reader.token, "/projects/" + own.project.num)).project.id, own.project.id)
    assert.equal((await call(reader.token, "/missions/" + own.mission.num)).mission.id, own.mission.id)
    await call(reader.token, "/projects/" + other.project.id, undefined, 404)
    await call(reader.token, "/missions/" + other.mission.id, undefined, 404)
  }
  for (const path of ["/projects", project, mission]) {
    const denied = await call(f.integration, path, undefined, 403)
    assert.equal(denied.error, "integration_route_forbidden")
  }
  await call(a.token, "/projects/" + hidden.id, undefined, 404)
  await call(a.token, "/missions/" + secret.id, undefined, 404)
  const detail = await call(a.token, project)
  assert.deepEqual(ids(detail.missions), visible)
  assert.equal(Object.values(detail.project.missions).reduce((a, b) => a + b), 2)
  assert.deepEqual(ids(detail.needs_you), [question.id])
  assert.deepEqual(ids(detail.recent_milestones), [milestone.id])
  const before = await call(a.token, mission)
  assert.deepEqual(ids(before.items), [question.id])
  assert.equal(before.items[0].awaiting, "user")
  assert.deepEqual(ids(before.milestones), [milestone.id])
  assert.deepEqual(f.counts(), initial)

  await f.answer()
  const answered = f.counts()
  const refreshed = await call(a.token, project)
  assert.deepEqual(refreshed.needs_you, [])
  assert.deepEqual(ids(refreshed.missions), visible)
  assert.equal(refreshed.project.id, alice.project.id)
  assert.deepEqual((await call(a.token, mission)).items, [])
  assert.deepEqual(f.counts(), answered)
  await f.edit()
  const survivor = await f.merge()
  const merged = f.counts()
  const moved = await call(a.token, project)
  assert.equal(moved.project.id, survivor.id)
  assert.equal(moved.merged_from.id, alice.project.id)
  assert.deepEqual(ids(moved.missions), visible)
  await alice.revoke(a.device_id)
  await call(a.token, mission, undefined, 401)
  const native = await call(alice.native, mission)
  assert.equal(native.mission.status, "Native edit")
  assert.equal(native.mission.project_id, survivor.id)
  assert.deepEqual(ids(native.milestones), [milestone.id])
  assert.equal(await coordinator(), alice.convo)
  assert.deepEqual(f.counts(), merged)
  t.diagnostic("Native row changes after answer / after edit and merge: " + answered.audit + " / " + merged.audit)
})
