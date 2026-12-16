import assert from "node:assert/strict"
import test from "node:test"
import { fixture, intake, address } from "./fixture.mjs"
import { Journal } from "../server/journal.ts"
import { openDatabase } from "../server/database.ts"

test("atomic intake, persistence, replay, conflicts and revisions", (t) => {
  const { journal: j, owner, home } = fixture(t)
  j.db.exec(
    "CREATE TRIGGER fail_second AFTER INSERT ON missions WHEN NEW.num=2 BEGIN SELECT RAISE(ABORT,'second mission'); END",
  )
  assert.throws(() => j.create(owner, intake), /second mission/)
  assert.equal(j.dashboard().projects.length, 0)
  for (const name of ["missions", "activity", "receipts"])
    assert.equal(j.db.prepare("select count(*) n from " + name).get().n, 0)
  j.db.exec("DROP TRIGGER fail_second")
  const result = j.create(owner, intake)
  assert.deepEqual(
    result.missions.map((m) => m.status),
    ["ready", "ready", "blocked"],
  )
  const second = new Journal(openDatabase(home))
  try {
    assert.deepEqual(second.create(owner, intake), result)
    assert.throws(() => second.create(owner, { ...intake, title: "Other" }), /conflict/)
    const change = { num: 1, revision: 1, key: "rename", change: { kind: "title", title: "New" } }
    const updated = j.update(owner, change)
    assert.equal(updated.revision, 2)
    assert.deepEqual(second.update(owner, change), updated)
    assert.throws(() => second.update(owner, { ...change, key: "stale" }), /revision/)
    assert.equal(second.dashboard().projects.length, 1)
    const next = second.bind(address("replacement"), 1)
    assert.throws(() => j.create(owner, intake), /coordinator/)
    assert.equal(j.dashboard().projects[0].coordinator.revision, next.revision)
  } finally {
    second.db.close()
  }
})
test("dependency references, cycles and check references", (t) => {
  const { journal: j, owner } = fixture(t)
  for (const dependency of [
    { outcome: "missing", gate: "task_done", check: "test" },
    { outcome: "docs", gate: "task_done", check: "absent" },
    { outcome: "migration", gate: "task_done", check: "test" },
    { outcome: "docs", gate: "pr_merged" },
  ]) {
    const plan = structuredClone(intake)
    plan.missions[0].depends_on = [dependency]
    assert.throws(() => j.create(owner, plan), /dependency|cycle/)
    assert.equal(j.dashboard().projects.length, 0)
  }
})

test("named task gate needs a passed check and failed writes leave history untouched", (t) => {
  const { journal: j, owner } = fixture(t)
  const data = structuredClone(intake)
  data.missions[2].depends_on = [{ outcome: "docs", gate: "task_done", check: "test" }]
  data.missions[2].launchRequired = false
  const p = j.create(owner, data)
  let m = p.missions[1]
  function update(change) {
    m = j.update(owner, { key: "step-" + m.revision, revision: m.revision, num: m.num, change })
  }
  const status = () => j.dashboard().projects[0].missions[2].status
  assert.equal(status(), "blocked")
  update({ kind: "blocker", blocker: "Waiting on data" })
  assert.throws(() => update({ kind: "reserve", role: "worker" }), /blocked/)
  assert.equal(j.history(owner, 1).length, 2)
  update({ kind: "blocker", blocker: null })
  update({ kind: "reserve", role: "worker" })
  const { id } = m.attempts[0]
  assert.equal(m.status, "active")
  update({ kind: "bind", id, agentId: "writer" })
  update({ kind: "receipt", id })
  const evidence = { summary: "Example", link: "https://example.invalid/example" }
  update({ kind: "report", id, evidence })
  assert.equal(status(), "blocked")
  update({ kind: "check", id, check: "test", result: "passed", evidence })
  assert.equal(status(), "ready")
})
test("unavailable SQLite blocks reservations and leaves no pending write", (t) => {
  const { journal: j, owner, home } = fixture(t)
  j.create(owner, intake)
  const other = openDatabase(home)
  j.db.exec("PRAGMA busy_timeout=1")
  other.exec("BEGIN EXCLUSIVE")
  try {
    assert.throws(
      () =>
        j.update(owner, { key: "locked", num: 1, revision: 1, change: { kind: "reserve", role: "worker" } }),
      /locked/,
    )
  } finally {
    other.exec("ROLLBACK")
    other.close()
  }
  assert.deepEqual(j.dashboard().projects[0].missions[0].attempts, [])
})
