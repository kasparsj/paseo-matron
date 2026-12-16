import assert from "node:assert/strict"
import { statSync } from "node:fs"
import test from "node:test"
import { fixture, intake } from "../fixture.mjs"
import { connect, readConnected, status, switchStandalone } from "../../server/connected.ts"
import { openDatabase } from "../../server/database.ts"
import { Journal } from "../../server/journal.ts"
import { journalFixture } from "./fixture.mjs"

test("two private homes follow one signed Journal and can be revoked independently", async t => {
  const f = await journalFixture(t, { signed: true })
  const { alice, second, question, milestone } = f
  const itemPath = "/items/" + question.id
  const methods = []
  f.http.on("request", req => methods.push(req.method))
  const homes = ["A", "B"].map(label => {
    const { home, journal, owner } = fixture(t)
    journal.create(owner, { ...intake, title: "Local release " + label })
    assert.equal(statSync(home).mode & 0o777, 0o700)
    assert.equal(status(home).mode, "standalone")
    return { home, owner, dashboard: journal.dashboard(), history: journal.history(owner, 1) }
  })
  assert.notEqual(homes[0].home, homes[1].home)
  assert.deepEqual(methods, [])

  const before = f.counts()
  let approvals = 0
  const [a, b] = await Promise.all(homes.map(async local => {
    const source = await connect(local.home, f.base, alice.name, async code => {
      approvals++
      await alice.approve(code)
    }, async verified => {
      assert.equal(verified.endpoint, f.base)
      assert.equal(verified.account, alice.name)
      assert.equal(verified.accountId, alice.id)
      return true
    })
    const selected = status(local.home)
    assert.equal(selected.mode, "connected")
    assert.deepEqual(selected.source, source)
    return { ...local, selected }
  }))
  assert.equal(approvals, 2)
  assert.notEqual(a.selected.scope, b.selected.scope)
  assert.notEqual(a.selected.source.deviceId, b.selected.source.deviceId)
  assert.deepEqual(f.counts(), before)

  const ids = rows => rows.map(row => row.id).sort()
  async function readOnly(action) {
    const baseline = f.counts()
    const first = methods.length
    await action()
    const requests = methods.slice(first)
    assert.ok(requests.length > 0)
    assert.ok(requests.every(method => method === "GET"))
    assert.deepEqual(f.counts(), baseline)
  }
  async function read(reader, expectedStatus, waiting) {
    await readOnly(async () => {
      const list = await readConnected(reader.home, "projects")
      const project = await readConnected(reader.home, "project", alice.project.id)
      const mission = await readConnected(reader.home, "mission", alice.mission.id)
      assert.deepEqual(ids(list.projects), [alice.project.id])
      assert.equal(project.project.id, alice.project.id)
      assert.deepEqual(ids(project.missions), ids([alice.mission, second]))
      assert.equal(project.missions.find(row => row.id === alice.mission.id).status, expectedStatus)
      assert.equal(mission.mission.id, alice.mission.id)
      assert.equal(mission.mission.project_id, alice.project.id)
      assert.equal(mission.mission.status, expectedStatus)
      assert.deepEqual(ids(mission.conversations), [alice.convo])
      for (const result of [project, mission]) {
        assert.deepEqual(ids(result.questions), waiting ? [question.id] : [])
        assert.deepEqual(ids(result.milestones), [milestone.id])
      }
      for (const result of [list, project, mission]) {
        assert.equal(result.scope, reader.selected.scope)
        assert.deepEqual(result.source, reader.selected.source)
      }
    })
  }

  for (const reader of [a, b]) await read(reader, alice.mission.status, true)
  await f.edit()
  for (const reader of [a, b]) await read(reader, "Native edit", true)
  await f.reply()
  for (const reader of [a, b]) await read(reader, "Native edit", false)
  assert.equal((await f.call(alice.token, itemPath)).item.state, "open")
  await f.answer()
  assert.equal((await f.call(alice.token, itemPath)).item.state, "closed")
  for (const reader of [a, b]) await read(reader, "Native edit", false)

  async function revoke(reader) {
    await alice.revoke(reader.selected.source.deviceId)
    await readOnly(() =>
      assert.rejects(readConnected(reader.home, "mission", alice.mission.id), /access denied/))
    assert.deepEqual(status(reader.home), reader.selected)
  }
  await revoke(a)
  await read(b, "Native edit", false)
  await revoke(b)
  assert.equal((await f.call(alice.token, "/coordinator")).convo_id, alice.convo)

  const calls = methods.length
  for (const reader of [a, b]) {
    switchStandalone(reader.home, reader.selected.scope)
    const journal = new Journal(openDatabase(reader.home))
    try {
      assert.equal(status(reader.home).mode, "standalone")
      assert.deepEqual(journal.dashboard(), reader.dashboard)
      assert.deepEqual(journal.history(reader.owner, 1), reader.history)
      assert.deepEqual(journal.owner(), reader.owner)
    } finally {
      journal.db.close()
    }
  }
  assert.equal(methods.length, calls)
})
