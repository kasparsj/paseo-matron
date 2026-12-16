import test from "node:test"
import assert from "node:assert/strict"
import { fixture, address, mission, intake } from "./fixture.mjs"
import { toolsFor } from "../server/tools.ts"
import { dashboard } from "../shared/model.ts"

export function session(journal, owner) {
  const request = { ...owner, purpose: "interactive", background: false }
  const tools = toolsFor(journal, request)
  const agent = { ...request, id: owner.agentId }
  async function call(name, args, caller = agent) {
    const tool = tools.find((t) => t.name === name)
    return (await tool.execute(tool.input.parse(args), { agent: caller })).structuredContent
  }
  return { tools, call, agent, request }
}
test("seven Bridge operations, shared dashboard, atomic plan and caller checks", async (t) => {
  const { journal: j, owner } = fixture(t)
  const { tools, call, request, agent } = session(j, owner)
  assert.deepEqual(
    tools.map((t) => t.name),
    ["project_create", "project_list", "mission_create", "mission_get", "mission_list", "mission_update"],
  )
  for (const delta of [
    { purpose: "history" },
    { background: true },
    { workspaceId: "other" },
    { agentId: "stranger" },
  ])
    assert.equal(toolsFor(j, { ...request, ...delta }).length, 0)
  const p = await call("project_create", { ...intake, missions: [] })
  assert.equal((await call("project_list", {})).projects[0].id, p.project.id)
  assert.match((await call("project_list", { num: 1 })).summary, /Release/)
  const add = {
    key: "follow",
    project: 1,
    revision: 1,
    mission: { ...mission("ship"), questions: ["Which build?"] },
  }
  const m = await call("mission_create", add)
  assert.deepEqual(await call("mission_create", add), m)
  assert.equal((await call("mission_list", {})).missions.length, 1)
  assert.match((await call("mission_get", { num: 1 })).summary, /ship.*project #1, 1 open item/)
  const rename = { num: 1, revision: 1, key: "rename", change: { kind: "title", title: "Ship safely" } }
  assert.equal((await call("mission_update", rename)).mission.title, "Ship safely")
  await assert.rejects(call("mission_create", { ...add, mission: { ...add.mission, title: "" } }))
  await assert.rejects(call("mission_update", { ...rename, change: { kind: "approve" } }))
  await assert.rejects(call("mission_update", { ...rename, roomId: "fake" }))
  await assert.rejects(call("project_list", {}, { ...agent, id: "other" }), /coordinator/)
  await assert.rejects(call("project_list", {}, { ...agent, workspaceId: "other" }), /coordinator/)
  const batch = { ...intake, key: "batch" }
  assert.deepEqual(await call("project_create", batch), await call("project_create", batch))
  const screen = dashboard.parse(j.dashboard())
  assert.deepEqual(
    (await call("mission_list", {})).missions,
    screen.projects.flatMap((p) => p.missions),
  )
  assert.deepEqual((await call("project_list", {})).projects, screen.projects)
  const next = j.bind(address("next"), 1)
  await assert.rejects(call("mission_update", rename), /coordinator/)
  assert.equal(session(j, owner).tools.length, 0)
  assert.equal((await session(j, next).call("project_list", {})).projects.length, 2)
  j.bind(address("coordinator"), 2)
  await assert.rejects(call("project_list", {}), /coordinator/)
})

test("entry matches the daemon identity and exposes a read-only dashboard", async (t) => {
  const { home, owner } = fixture(t)
  const previous = process.env.PASEO_HOME
  process.env.PASEO_HOME = home
  try {
    const { default: contribute } = await import("../index.server.ts")
    let open, read
    const close = contribute({
      handle(rpc, handler) {
        assert.equal(rpc.name, "dashboard")
        read = handler
      },
      addHook(name, handler) {
        assert.equal(name, "agent.open.before")
        open = handler
      },
    })
    t.after(close)
    const request = { ...owner, purpose: "interactive", background: false, tools: [] }
    const context = (serverId) => ({ paseo: { hosts: { list: async () => ({ self: { serverId } }) } } })
    assert.equal(await open({ request }, context("wrong")), undefined)
    const bound = await open({ request }, context("ubuntu"))
    assert.equal(bound.tools.length, 6)
    assert.deepEqual(read({}), { projects: [] })
  } finally {
    if (previous === undefined) delete process.env.PASEO_HOME
    else process.env.PASEO_HOME = previous
  }
})
