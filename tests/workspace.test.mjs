import assert from "node:assert/strict"
import test from "node:test"
import { createApproval } from "../client/approval.ts"
import { createWorkspaceNavigation, matchesWorkspace } from "../client/workspace.ts"

function workspace(id, hostId = "host-a") {
  return {
    id, hostId, ref: { kind: "workspace", hostId, id, key: hostId + "/" + id },
    projectId: "project-a", directory: "/same/path", name: "Review", background: false, archivingAt: null,
  }
}

const a = workspace("alpha")
const b = workspace("beta")
const host = a.hostId

test("command carries only a one-use lookup, bound to this contribution, host and signed viewer", t => {
  let viewer
  const approval = { marker: () => viewer }
  const nav = createWorkspaceNavigation(approval)
  t.after(nav.clear)
  const locked = nav.request(a)
  viewer = {}
  assert.equal(nav.consume(locked.lookup, host), "locked")
  assert.equal(nav.consume(locked.lookup, host), undefined)
  const params = nav.request(a)
  assert.deepEqual(Object.keys(params), ["lookup"])
  assert.match(params.lookup, /^[0-9a-f-]{36}$/)
  assert.equal(createWorkspaceNavigation(approval).consume(params.lookup, host), undefined)
  assert.deepEqual(nav.consume(params.lookup, host), { ref: a.ref, projectId: a.projectId, marker: viewer })
  assert.equal(nav.consume(params.lookup, host), undefined)
  const wrongHost = nav.request(a)
  assert.equal(nav.consume(wrongHost.lookup, "host-b"), undefined)
  assert.equal(nav.consume(wrongHost.lookup, host), undefined)
  const old = nav.request(a)
  viewer = {}
  assert.equal(nav.consume(old.lookup, host), undefined)
  const signedOut = nav.request(b)
  viewer = undefined
  assert.equal(nav.consume(signedOut.lookup, host), undefined)
})

test("replacement, sidebar and the 60 second deadline invalidate pending commands", t => {
  const marker = {}
  const nav = createWorkspaceNavigation({ marker: () => marker })
  t.after(nav.clear)
  let now = 100
  t.mock.method(Date, "now", () => now)
  const versions = []
  const stop = nav.subscribe(() => versions.push(nav.version()))
  const first = nav.request(a)
  const second = nav.request(b)
  const again = nav.request(b)
  assert.equal(nav.consume(first.lookup, host), undefined)
  assert.equal(nav.consume(second.lookup, host), undefined)
  now += 59_999
  assert.deepEqual(nav.consume(again.lookup, host).ref, b.ref)
  const expired = nav.request(a)
  now += 60_000
  assert.equal(nav.consume(expired.lookup, host), undefined)
  const pending = nav.request(b)
  nav.clear()
  stop()
  assert.deepEqual(versions, [1, 2, 3, 4, 5, 6])
  assert.equal(nav.consume(pending.lookup, host), undefined)
})

test("workspace identity survives rename, never follows a directory, archive or different host", () => {
  const marker = {}
  const nav = createWorkspaceNavigation({ marker: () => marker })
  const { lookup } = nav.request(a)
  const req = nav.consume(lookup, host)
  assert.ok(matchesWorkspace(req, { ...a, name: "Renamed" }))
  for (const other of [null, b, workspace(a.id, "host-b"), { ...a, projectId: "other" },
    { ...a, projectId: undefined }, { ...a, background: true }, { ...a, archivingAt: "now" }])
    assert.equal(matchesWorkspace(req, other), false)
  for (const change of [{ ref: b.ref }, { hostId: "host-b" }, { projectId: "" },
    { background: true }, { archivingAt: "now" }]) assert.equal(nav.request({ ...a, ...change }), undefined)
  // Restoring even the identical ID does not renew a spent request.
  assert.equal(nav.consume(lookup, host), undefined)
})

test("a parked signer's marker survives resume but not invalidation, scope change or disposal", () => {
  for (const stop of ["invalidate", "scope", "close"]) {
    const approval = createApproval()
    const session = { id: "private", seq: 1, source: {}, viewer: {} }
    assert.equal(approval.marker(host), undefined)
    approval.park(host, "scope", session)
    const marker = approval.marker(host)
    assert.ok(marker && marker !== session)
    assert.equal(approval.marker("elsewhere"), undefined)
    assert.equal(approval.resume(host, "scope"), session)
    assert.equal(approval.marker(host), marker)
    if (stop === "invalidate") approval.invalidate(session)
    if (stop === "scope") approval.observe(host, "new")
    if (stop === "close") approval.close()
    assert.equal(approval.marker(host), undefined)
  }
})
