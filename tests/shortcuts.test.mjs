import assert from "node:assert/strict"
import test from "node:test"
import { createApproval } from "../client/approval.ts"

const host = "host-a"
const scope = "scope-a"
const projectA = "pj_1111111111111111"
const projectB = "pj_2222222222222222"
const missionA = "ms_1111111111111111"
const missionB = "ms_2222222222222222"
const pairA = { projectId: projectA, missionId: missionA }
const pairB = { projectId: projectA, missionId: missionB }

function session() {
  return {
    id: "session", seq: 1, viewer: {},
    source: { endpoint: "https://journal.example", account: "account", accountId: 1, deviceId: 2 },
  }
}

function workspace(approval, id = "alpha", projectId = "paseo-project", hostId = host) {
  return { ref: { kind: "workspace", hostId, id, key: hostId + "/" + id }, projectId, marker: approval.marker(host) }
}

function unlocked() {
  const approval = createApproval()
  const current = session()
  assert.ok(approval.activate(host, scope, current))
  return { approval, current, shortcuts: current.shortcuts }
}

test("per-workspace pairs take precedence and project suggestions stay independent", () => {
  const { approval, shortcuts } = unlocked()
  const a = workspace(approval)
  const b = workspace(approval, "beta")
  const unlinked = workspace(approval, "gamma")
  const anotherProject = workspace(approval, "alpha", "other-project")

  shortcuts.remember(a, pairA)
  shortcuts.remember(b, pairB)
  assert.equal(shortcuts.suggestion(a), undefined)
  assert.equal(shortcuts.get(unlinked), undefined)
  shortcuts.remember(a, { projectId: projectA })
  shortcuts.remember(b, { projectId: projectB })
  assert.equal(shortcuts.suggestion(a), projectB)
  assert.deepEqual(shortcuts.get(a), pairA)
  assert.deepEqual(shortcuts.get(b), pairB)
  assert.deepEqual(shortcuts.get(unlinked), { projectId: projectB })
  assert.equal(shortcuts.get(anotherProject), undefined)

  shortcuts.remember(a, { projectId: projectB, missionId: missionA })
  assert.deepEqual(shortcuts.get(a), { projectId: projectB, missionId: missionA })
  assert.deepEqual(shortcuts.get(b), pairB)
  shortcuts.forget(a, "mission")
  assert.deepEqual(shortcuts.get(a), { projectId: projectB })
  assert.deepEqual(shortcuts.get(b), pairB)
  shortcuts.forget(a, "project")
  assert.equal(shortcuts.get(a), undefined)
  assert.deepEqual(shortcuts.get(b), pairB)
})

test("shortcuts accept only native IDs with an owning workspace marker and keep ID-only values", () => {
  const { approval, shortcuts } = unlocked()
  const a = workspace(approval)
  for (const invalid of [{ projectId: 12 }, { projectId: "Review" }, { projectId: projectA, missionId: "12" }]) {
    shortcuts.remember(a, invalid)
    assert.equal(shortcuts.get(a), undefined)
  }

  const destination = { ...pairA, title: "Private", directory: "/private/path" }
  shortcuts.remember(a, destination)
  destination.projectId = projectB
  const saved = shortcuts.get(a)
  assert.deepEqual(saved, pairA)
  saved.missionId = missionB
  assert.deepEqual(shortcuts.get(a), pairA)

  for (const wrong of [
    { ...a, marker: {} }, workspace(approval, "alpha", "paseo-project", "host-b"),
    { ...a, projectId: "" }, { ...a, ref: { ...a.ref, id: "" } },
    { ...a, ref: { ...a.ref, kind: "project" } },
  ]) {
    assert.equal(shortcuts.get(wrong), undefined)
    shortcuts.forget(wrong, "mission")
    shortcuts.remember(wrong, { projectId: projectB })
  }
  assert.deepEqual(shortcuts.get(a), pairA)
  assert.equal(shortcuts.suggestion(a), undefined)
})

test("invalidating a workspace pair, mission or project removes only matching destinations", () => {
  const { approval, shortcuts } = unlocked()
  const a = workspace(approval)
  const b = workspace(approval, "beta")
  const elsewhere = workspace(approval, "alpha", "other-project")
  const elsewherePair = { projectId: projectB, missionId: missionA }
  shortcuts.remember(a, { projectId: projectA })
  shortcuts.remember(elsewhere, { projectId: projectB })
  shortcuts.remember(a, pairA)
  shortcuts.remember(b, pairA)
  shortcuts.remember(elsewhere, elsewherePair)

  // Observing a workspace disappear forgets its pair and leaves the project suggestion.
  shortcuts.forget(a, "mission")
  assert.deepEqual(shortcuts.get(a), { projectId: projectA })
  assert.deepEqual(shortcuts.get(b), pairA)
  shortcuts.remember(a, pairA)
  shortcuts.invalidateMission(pairA)
  assert.deepEqual(shortcuts.get(a), { projectId: projectA })
  assert.deepEqual(shortcuts.get(b), { projectId: projectA })
  assert.deepEqual(shortcuts.get(elsewhere), elsewherePair)

  shortcuts.remember(a, pairB)
  shortcuts.prune([projectB])
  assert.equal(shortcuts.get(a), undefined)
  assert.equal(shortcuts.suggestion(b), undefined)
  assert.deepEqual(shortcuts.get(elsewhere), elsewherePair)
  shortcuts.invalidateProject(projectB)
  assert.equal(shortcuts.get(elsewhere), undefined)
  assert.equal(shortcuts.suggestion(elsewhere), undefined)
})

test("shortcuts require verification, survive park and resume, and stay private to each viewer", () => {
  const { approval, current, shortcuts } = unlocked()
  const a = workspace(approval)
  shortcuts.remember(a, pairA)

  const second = createApproval()
  const enrolling = { ...session(), expiresAt: Date.now() + 60_000 }
  assert.equal(second.activate(host, scope, enrolling), false)
  assert.equal(enrolling.shortcuts, undefined)
  const other = session()
  assert.ok(second.activate(host, scope, other))
  assert.equal(other.shortcuts.get(workspace(second)), undefined)
  other.shortcuts.remember(a, pairB)
  assert.equal(other.shortcuts.get(workspace(second)), undefined)

  approval.park(host, scope, current)
  assert.equal(approval.marker(host), a.marker)
  assert.equal(current.shortcuts, shortcuts)
  assert.equal(shortcuts.get(a), undefined)
  shortcuts.forget(a, "mission")
  shortcuts.prune([])
  assert.equal(approval.resume(host, scope), current)
  assert.deepEqual(shortcuts.get(a), pairA)
})

test("invalidated, replaced and disposed sessions drop shortcuts and reject retained references", () => {
  for (const stop of [
    (approval, current) => approval.invalidate(current),
    approval => approval.observe(host, "new-scope"),
    approval => approval.observe(host),
    approval => approval.observe("host-b", scope),
    (approval, current) => approval.activate(host, "new-scope", current),
    approval => approval.activate(host, scope, session()),
    approval => approval.close(),
    (approval, current) => { current.source.endpoint = "https://other.example" },
    (approval, current) => { current.source.account = "other" },
    (approval, current) => { current.source.accountId++ },
    (approval, current) => { current.source.deviceId++ },
  ]) {
    const { approval, current, shortcuts } = unlocked()
    const a = workspace(approval)
    shortcuts.remember(a, pairA)
    shortcuts.remember(a, { projectId: projectB })
    stop(approval, current)
    assert.equal(shortcuts.get(a), undefined)
    assert.equal(shortcuts.suggestion(a), undefined)
    assert.equal(current.shortcuts, undefined)
    const replacement = session()
    if (approval.activate(host, scope, replacement)) {
      const newRequest = workspace(approval)
      assert.notEqual(newRequest.marker, a.marker)
      shortcuts.remember(newRequest, pairA)
      replacement.shortcuts.remember(a, pairB)
      assert.equal(shortcuts.get(newRequest), undefined)
      assert.equal(replacement.shortcuts.get(newRequest), undefined)
    }
  }
})
