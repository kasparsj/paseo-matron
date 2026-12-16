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
    let open
    const handlers = new Map()
    const close = contribute({
      handle(rpc, handler) {
        handlers.set(rpc.name, handler)
      },
      addHook(name, handler) {
        if (name === "agent.turn.after") return
        assert.equal(name, "agent.open.before")
        open = handler
      },
    })
    t.after(close)
    const request = { ...owner, purpose: "interactive", background: false, tools: [] }
    const subscription = { ready: Promise.resolve(), subscribe() {}, async release() {} }
    const context = (serverId) => ({ paseo: {
      hosts: { list: async () => ({ self: { serverId } }) },
      observeEvents: () => subscription,
      workspaces: { list: async () => ({ subscription }) },
    } })
    assert.equal(await open({ request }, context("wrong")), undefined)
    const bound = await open({ request }, context("ubuntu"))
    assert.equal(bound.tools.length, 6)
    assert.deepEqual([...handlers.keys()].sort(), [
      "dashboard", "journal.setup", "journal.switch", "operator.execute", "viewer", "viewer.first",
    ])
    assert.deepEqual(handlers.get("dashboard")({}, context("ubuntu")), { mode: "standalone", scope: "default", projects: [] })
    await assert.rejects(handlers.get("operator.execute")({ token: "0".repeat(64) }, context("ubuntu")), /grant/)
  } finally {
    if (previous === undefined) delete process.env.PASEO_HOME
    else process.env.PASEO_HOME = previous
  }
})

test("intake limits and graph errors leave no project, activity or receipt", async (t) => {
  const { journal, owner } = fixture(t)
  const { call } = session(journal, owner)
  const repeat = (count, fn) => Array.from({ length: count }, (_, i) => fn(i))
  const checks = repeat(24, (i) => ({ key: "key-" + i, title: "Check" }))
  const edges = checks.map(({ key }) => ({ outcome: "docs", gate: "task_done", check: key }))
  for (const patch of [
    { key: "" }, { key: "-start" }, { key: "Mixed" }, { key: "bad key" }, { key: "x".repeat(41) },
    { title: "x".repeat(201) }, { next: "x".repeat(4001) }, { checks: [] },
    { checks: [{ key: "_", title: "bad" }] }, { checks: [...checks, checks[0]] },
    { checks: [checks[0], checks[0]] }, { depends_on: [...edges, edges[0]] },
    { key: "docs" }, { depends_on: [{ outcome: "migration", gate: "task_done", check: "test" }] },
    { depends_on: [edges[0], edges[0]] },
  ]) {
    const data = structuredClone(intake)
    data.missions[1].checks = checks
    Object.assign(data.missions[0], patch)
    await assert.rejects(call("project_create", data), /Invalid|Too |Duplicate|cycle/)
  }
  const missions = repeat(24, (i) => mission("m-" + i))
  missions[0] = { ...missions[0], key: "x".repeat(40), checks }
  missions[1] = { ...missions[1], depends_on: edges.map((e) => ({ ...e, outcome: missions[0].key })) }
  await assert.rejects(call("project_create", { ...intake, missions: [...missions, mission("extra")] }))
  for (const table of ["projects", "missions", "activity", "receipts"])
    assert.equal(journal.db.prepare("SELECT count(*) n FROM " + table).get().n, 0)
  const input = { ...intake, missions, title: "x".repeat(200), instructions: "x".repeat(4000) }
  const result = await call("project_create", input)
  assert.equal(result.project.missions.length, 24)
  assert.deepEqual(result.project, journal.dashboard().projects[0])
})

test("public Bridge rejects invalid titles and unknown sessions before calling Journal", async () => {
  const { createMissionsHandlers } = await import("../server/bridge/lib/missions-tools.js")
  const handlers = createMissionsHandlers({
    sessions: new Map([["local", { roomId: "local", coordinator: true }]]),
    journalConvoIdFor: () => "local",
    client: { create: () => assert.fail("unexpected write") },
  })
  assert.equal((await handlers.create({ roomId: "local", title: "" })).status, 400)
  assert.equal((await handlers.create({ roomId: "other", title: "Forbidden" })).status, 404)
})

test("tool errors preserve the successful response and ordered history", async (t) => {
  const { journal, owner } = fixture(t)
  const { call } = session(journal, owner)
  const input = { ...intake, missions: [] }
  const saved = await call("project_create", input)
  await assert.rejects(call("project_create", { ...input, title: "Other" }), /key conflict/)
  await assert.rejects(call("project_list", { num: 2 }), /Unknown project/)
  await assert.rejects(call("mission_get", { num: 1 }), /Unknown mission/)
  const add = { project: 1, revision: 1, key: "add", mission: mission("docs") }
  const added = await call("mission_create", add)
  await assert.rejects(call("mission_create", { ...add, key: "stale" }), /Stale project/)
  await assert.rejects(call("mission_create", { ...add, revision: 2, key: "dup" }), /Duplicate mission/)
  const edit = { num: 1, revision: 1, key: "title", change: { kind: "title", title: "New" } }
  const edited = await call("mission_update", edit)
  await assert.rejects(call("mission_update", { ...edit, key: "stale" }), /Stale mission/)
  assert.deepEqual(await call("project_create", input), saved)
  assert.deepEqual(await call("mission_create", add), added)
  assert.deepEqual(await call("mission_update", edit), edited)
  assert.deepEqual((await call("mission_get", { num: 1 })).mission, edited.mission)
  assert.equal((await call("project_list", { num: 1 })).activity.length, 3)
})
