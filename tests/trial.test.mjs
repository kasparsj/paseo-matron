import test from "node:test"
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { fixture, intake, approval, observation, address, pr } from "./fixture.mjs"
import { Journal } from "../server/journal.ts"
import { openDatabase } from "../server/database.ts"

const evidence = { summary: "Tested example", link: "https://example.invalid/check" }
const reserve = { kind: "reserve", role: "worker" }
function edit(j, owner, m, change, key = randomUUID()) {
  return j.update(owner, { key, num: m.num, revision: m.revision, change })
}
function report(j, owner, m, role, name) {
  m = edit(j, owner, m, { kind: "reserve", role })
  const id = m.attempts.at(-1).id
  m = edit(j, owner, m, { kind: "bind", agentId: name, id })
  m = edit(j, owner, m, { kind: "receipt", id })
  return edit(j, owner, m, { kind: "report", evidence, id })
}
function verify(j, owner, m, result) {
  return edit(j, owner, m, { kind: "check", result, id: m.attempts.at(-1).id, check: "test", evidence })
}
function reviewed(t) {
  const { journal: j, owner } = fixture(t)
  let [lib, , app] = j.create(owner, intake).missions
  lib = report(j, owner, lib, "worker", "worker")
  lib = report(j, owner, lib, "reviewer", "reviewer")
  lib = verify(j, owner, lib, "passed")
  return { j, owner, lib, app }
}

test("rework, receipt checks, independent verification and replacement", (t) => {
  const { journal: j, owner, home } = fixture(t)
  let [lib, doc] = j.create(owner, intake).missions
  lib = report(j, owner, lib, "worker", "original")
  assert.equal(lib.status, "active")
  assert.throws(() => verify(j, owner, lib, "passed"), /independent/)
  lib = edit(j, owner, lib, { kind: "reserve", role: "reviewer" })
  const id = lib.attempts.at(-1).id
  assert.throws(() => edit(j, owner, lib, { kind: "bind", id, agentId: "original" }), /independent/)
  lib = edit(j, owner, lib, { kind: "bind", id, agentId: "reviewer" })
  assert.throws(() => edit(j, owner, lib, { kind: "report", id, evidence }), /receipt/)
  lib = edit(j, owner, lib, { kind: "uncertain", id })
  assert.equal(lib.status, "blocked")
  assert.throws(() => edit(j, owner, lib, reserve), /blocked/)
  lib = edit(j, owner, lib, { kind: "receipt", id })
  lib = edit(j, owner, lib, { kind: "report", id, evidence })
  lib = verify(j, owner, lib, "failed")
  assert.throws(() => verify(j, owner, lib, "passed"), /Rework/)
  doc = verify(j, owner, report(j, owner, doc, "worker", "writer"), "passed")
  assert.equal(doc.status, "done")
  lib = report(j, owner, lib, "worker", "original")
  lib = verify(j, owner, report(j, owner, lib, "reviewer", "reviewer"), "passed")
  const fresh = new Journal(openDatabase(home))
  try {
    const next = fresh.bind(address("next"), 1)
    const p = fresh.dashboard(next).projects[0]
    assert.deepEqual(p.returnTo, intake.returnTo)
    assert.deepEqual(p.missions[0], lib)
    assert.equal(lib.status, "blocked")
    assert.equal(lib.needsMergeDecision, true)
    assert.equal(lib.mergeVerified, false)
    assert.equal(lib.evidence.length, 6)
    assert.equal(lib.owner.agentId, "original")
    assert.equal(lib.reviewer.agentId, "reviewer")
    assert.throws(() => edit(j, owner, lib, { kind: "title", title: "stale" }), /coordinator/)
    assert.equal(p.missions[2].status, "blocked")
  } finally {
    fresh.db.close()
  }
})

for (const [name, modify] of Object.entries({
  "approval alone": (f) => delete f.merge,
  "closed unmerged": (f) => (f.merge.state = "closed"),
  "wrong head": (f) => (f.merge.pr.head = "c".repeat(40)),
  "wrong PR": (f) => f.merge.pr.number++,
  "wrong base": (f) => (f.merge.pr.base = "release"),
  "wrong repository": (f) => (f.merge.pr.repository = "other/library"),
  "missing merge commit": (f) => delete f.merge.mergeCommit,
  "unverified merge": (f) => (f.merge.verified = false),
  "denied launch": (f) => (f.launch.answer = "denied"),
  "revoked merge": (f) => (f.approve.answer = "revoked"),
  "stale approval": (f) => f.approve.revision++,
  "wrong approved head": (f) => (f.approve.scope.pr.head = "d".repeat(40)),
  "wrong runtime": (f) => (f.launch.scope.target.runtime = "other"),
  "wrong task": (f) => (f.launch.scope.target.task = "another"),
  "wrong target": (f) => (f.launch.scope.target.serverId = "other"),
  "wrong role": (f) => (f.launch.scope.role = "reviewer"),
})) {
  test("migration stays blocked with " + name, (t) => {
    const { j, owner, lib, app } = reviewed(t)
    const f = structuredClone({ approve: approval(lib), launch: approval(app), merge: observation() })
    modify(f)
    j.recordFixture(lib.num, "approve", f.approve)
    j.recordFixture(app.num, "launch", f.launch)
    if (f.merge) j.recordFixture(lib.num, "observed", f.merge)
    const m = j.dashboard().projects[0].missions[2]
    assert.equal(m.status, "blocked")
    assert.throws(() => edit(j, owner, m, reserve), /blocked/)
    assert.equal(m.attempts.length, 0)
  })
}
test("verified merge, replay, reachability, one reservation and generation acknowledgement", (t) => {
  const { j, owner, lib, app } = reviewed(t)
  j.recordFixture(lib.num, "approve", approval(lib))
  j.recordFixture(app.num, "launch", approval(app))
  const doc = j.dashboard().projects[0].missions[1]
  verify(j, owner, report(j, owner, doc, "worker", "writer"), "passed")
  const fact = observation()
  const snapshot = () => j.dashboard().projects[0]
  const before = snapshot()
  j.recordFixture(lib.num, "merge", fact)
  const fresh = snapshot()
  assert.equal(fresh.missions.filter((m) => m.status === "ready").length, 1)
  assert.equal(fresh.missions[2].status, "ready")
  let m = edit(j, owner, fresh.missions[2], { kind: "ack", generation: before.pending })
  assert.equal(snapshot().acknowledged, before.pending)
  assert.ok(snapshot().pending > snapshot().acknowledged)
  m = edit(j, owner, m, { kind: "reachability", reachable: false })
  assert.throws(() => edit(j, owner, m, reserve), /blocked/)
  m = edit(j, owner, m, { kind: "reachability", reachable: true })
  const started = edit(j, owner, m, reserve, "start")
  assert.deepEqual(edit(j, owner, m, reserve, "start"), started)
  j.recordFixture(lib.num, "merge", fact)
  assert.throws(() => j.recordFixture(lib.num, "merge", { ...fact, pr: { ...pr, number: 43 } }), /conflict/)
  assert.throws(() => edit(j, owner, started, reserve), /blocked/)
  assert.equal(snapshot().missions[2].attempts.length, 1)
  assert.equal(snapshot().missions[0].observations.length, 1)
  const changes = j.history(owner, 1)
  assert.deepEqual(
    changes.map((c) => c.seq),
    changes.map((_, i) => i + 1),
  )
  assert.equal(changes.filter((c) => c.request === "merge").length, 1)
})
