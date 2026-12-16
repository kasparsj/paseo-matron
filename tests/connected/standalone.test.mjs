import test from "node:test"
import assert from "node:assert/strict"
import { Socket } from "node:net"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fixture, intake } from "../fixture.mjs"
import { answer, review } from "../../server/actions.ts"

// Run the real contribution with only the Paseo SDK substituted. No daemon or Journal service.
test("unconfigured fresh and existing homes use SQLite without network calls", async t => {
  const previous = process.env.PASEO_HOME
  const fresh = mkdtempSync(join(tmpdir(), "matron-empty-"))
  t.after(() => {
    if (previous === undefined) delete process.env.PASEO_HOME
    else process.env.PASEO_HOME = previous
    rmSync(fresh, { recursive: true, force: true })
  })
  const { home, journal, owner } = fixture(t)
  journal.create(owner, intake)
  answer(journal, review(journal, 1), "approve", "worker")
  journal.update(owner, { num: 2, revision: 1, key: "pending", change: { kind: "reserve", role: "worker" } })
  const original = journal.dashboard()
  const history = journal.history(owner, 1)
  const blocked = () => { throw Error("Unexpected network call") }
  const network = t.mock.method(Socket.prototype, "connect", blocked)
  const requests = t.mock.method(globalThis, "fetch", blocked)
  const { default: contribute } = await import("../../index.server.ts")
  const subscription = { ready: Promise.resolve(), subscribe() {}, async release() {} }
  const paseo = {
    observeEvents: () => subscription,
    workspaces: { list: async () => ({ subscription }) },
    hosts: { list: async () => ({ self: { serverId: owner.serverId } }) },
  }
  for (const dir of [fresh, home]) {
    process.env.PASEO_HOME = dir
    const handlers = new Map()
    const close = contribute({
      handle: (rpc, run) => handlers.set(rpc.name, run),
      addHook: (name, run) => handlers.set(name, run),
    })
    try {
      const result = await handlers.get("dashboard")({}, { paseo })
      assert.equal(result.mode, "standalone")
      assert.deepEqual(result.projects, dir === fresh ? [] : original.projects)
      const request = { ...owner, purpose: "interactive", background: false, tools: [] }
      const opened = await handlers.get("agent.open.before")({ request }, { paseo })
      assert.equal(opened?.tools.length ?? 0, dir === fresh ? 0 : 6)
    } finally {
      await close()
    }
  }
  assert.deepEqual(journal.history(owner, 1), history)
  assert.deepEqual(journal.owner(), owner)
  assert.equal(requests.mock.callCount(), 0)
  assert.equal(network.mock.callCount(), 0)
})
