import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"
import test from "node:test"
import { address, approval, fixture, intake, observation } from "./fixture.mjs"
import { toolsFor } from "../server/tools.ts"
import { Journal } from "../server/journal.ts"
import { answer, review } from "../server/actions.ts"
import { openDatabase } from "../server/database.ts"
import { prepare } from "../skills/paseo-matron-coordinator/scripts/prepare.mjs"

const route = (owner) => ({
  action: "route",
  owner,
  directory: { self: { serverId: "ubuntu" }, hosts: [] },
  snapshot: { id: owner.agentId, workspaceId: owner.workspaceId, status: "idle" },
})

test("discover the pinned conversation, including exact remote destination, or stop", () => {
  const owner = { ...address("coordinator"), revision: 1 }
  const input = route(owner)
  const script = fileURLToPath(new URL("../skills/paseo-matron-coordinator/scripts/prepare.mjs", import.meta.url))
  const run = spawnSync(process.execPath, [script], { input: JSON.stringify(input), encoding: "utf8" })
  assert.equal(run.status, 0, run.stderr)
  assert.deepEqual(JSON.parse(run.stdout), { agentId: owner.agentId })
  for (const patch of [{ id: "other" }, { workspaceId: "other" }, { archivedAt: "yesterday" }, { background: true }])
    assert.throws(() => prepare({ ...input, snapshot: { ...input.snapshot, ...patch } }))
  input.directory.self.serverId = "origin"
  assert.throws(() => prepare(input))
  const host = { serverId: "ubuntu", enabled: true, status: "online" }
  input.directory.hosts.push(host)
  assert.deepEqual(prepare(input), { serverId: "ubuntu", agentId: owner.agentId })
  host.status = "offline"
  assert.throws(() => prepare(input))
})

function session(journal, owner) {
  const agent = { ...owner, id: owner.agentId, purpose: "interactive", background: false }
  const tools = toolsFor(journal, agent)
  return async (name, args = {}) => {
    const tool = tools.find((t) => t.name === name)
    assert.ok(tool, "missing " + name)
    return (await tool.execute(tool.input.parse(args), { agent })).structuredContent
  }
}

const request = {
  key: randomUUID(),
  source: { ...address("requester"), workspaceId: "source" },
  returnTo: { ...address("requester"), workspaceId: "source" },
  goal: "Update the library, document the API and migrate the Mac app after the library PR merges.",
  instructions: "Independent library review. Ask before merging.",
}
const preferences = [
  { text: "Briefly summarize risks." },
  { serverId: "ubuntu", workspaceId: "source", text: "Link API docs." },
  { serverId: "other", workspaceId: "source", text: "Wrong host." },
  { serverId: "ubuntu", workspaceId: "elsewhere", text: "Wrong workspace." },
]
const start = (owner, page, envelope = request) =>
  prepare({ action: "intake", owner, ...page, request: envelope, preferences })

test("intake refuses partial lists, mixed bindings, ambiguous scope and changed requests", async (t) => {
  const { journal, owner } = fixture(t)
  const call = session(journal, owner)
  const empty = await call("project_list")
  assert.throws(() => start(owner, { ...empty, total: 1 }))
  assert.throws(() => prepare({ action: "intake", owner, ...empty, request, preferences: [{ workspaceId: "source", text: "X" }] }))
  const fields = start(owner, empty).create
  assert.ok(fields.instructions.includes("Link API docs."))
  assert.ok(fields.instructions.includes("Briefly summarize risks."))
  assert.ok(!fields.instructions.includes("Wrong"))
  await call("project_create", { ...intake, ...fields })
  const page = await call("project_list")
  assert.throws(() => start({ ...owner, revision: 2 }, page))
  for (const change of [{ goal: "Another" }, { instructions: "Changed" }, { returnTo: address("other") }])
    assert.throws(() => start(owner, page, { ...request, ...change }))
  assert.throws(() => start(owner, { projects: [...page.projects, ...page.projects], total: 2 }))
})

test("a PR learned after intake needs a fixed verification mission before migration", async (t) => {
  const { journal, owner } = fixture(t)
  const call = session(journal, owner)
  const [library, docs, migration] = intake.missions
  const { project } = await call("project_create", {
    ...intake, missions: [{ ...library, pr: undefined }, docs],
  })
  const add = async (mission) => {
    const { revision } = (await call("project_list", { num: project.num })).project
    return (await call("mission_create", { project: project.num, revision, key: randomUUID(), mission })).mission
  }
  await assert.rejects(add(migration), /Invalid dependency/)
  const verification = await add({
    ...library, key: "verify", title: "Verify library PR", target: { ...library.target, task: "Check PR head" },
    depends_on: [{ outcome: "library", gate: "task_done", check: "test" }],
  })
  assert.equal(verification.status, "blocked")
  const app = await add({ ...migration, depends_on: [{ outcome: verification.key, gate: "pr_merged" }] })
  assert.equal(app.status, "blocked")
  assert.ok(app.reasons.some((reason) => reason.includes(verification.title)))
})

test("lost task intent and competing final replies fail closed across owners", async (t) => {
  const { journal, owner } = fixture(t)
  let call = session(journal, owner)
  const { project } = await call("project_create", intake)
  const read = () => call("project_list", { num: project.num })
  const [lib, doc] = project.missions
  const edit = async (mission, change) => (await call("mission_update", {
    num: mission.num, revision: mission.revision, key: randomUUID(), change,
  })).mission
  const reserved = await edit(lib, { kind: "reserve", role: "worker" })
  const id = reserved.attempts[0].id
  const bound = await edit(reserved, { kind: "bind", id, agentId: "worker" })
  const first = prepare({ action: "intent", owner, ...await read(), kind: "task", num: lib.num })
  assert.deepEqual(first.to, bound.owner)
  await call("mission_update", first.update)
  const next = journal.bind(address("next"), owner.revision)
  call = session(journal, next)
  const state = await read()
  const plan = (kind, num) => prepare({ action: "intent", owner: next, ...state, kind, num })
  assert.throws(() => plan("task", lib.num), /previous send/)
  assert.throws(() => prepare({ action: "intent", owner, ...state, kind: "task", num: lib.num }))
  const uncertain = await edit(state.project.missions[0], { kind: "uncertain", id })
  await assert.rejects(edit(uncertain, { kind: "reserve", role: "worker" }), /blocked/)
  const held = await read()
  assert.throws(() => prepare({ action: "intent", owner: next, ...held, kind: "task", num: lib.num }))
  const finish = (num) => prepare({ action: "intent", owner: next, ...held, kind: "final", num })
  const a = finish(lib.num)
  const b = finish(doc.num)
  await call("mission_update", a.update)
  await assert.rejects(call("mission_update", b.update), /Stale mission/)
})

test("queued request survives mid-review transfer, gated migration and replay with one briefing", async (t) => {
  const { journal, owner, home } = fixture(t)
  const former = session(journal, owner)
  let call = former
  let current = owner
  const messages = []
  // Scripted chat adapter. Journal mutations go through the agent tools.
  const queue = (destination, prompt, notifyOnFinish) =>
    messages.push({ ...destination, prompt, activeTurnBehavior: "queue", notifyOnFinish })
  queue(prepare(route(owner)), JSON.stringify(request), false)
  const envelope = JSON.parse(messages[0].prompt)
  const fields = start(owner, await call("project_list"), envelope).create
  const plan = { ...intake, ...fields }
  const { project } = await call("project_create", plan)
  const read = () => call("project_list", { num: project.num })
  const get = async (num) => (await call("mission_get", { num })).mission
  const edit = async (num, change) =>
    (await call("mission_update", { num, revision: (await get(num)).revision, key: randomUUID(), change })).mission
  const intent = async (kind, num) => prepare({ action: "intent", owner: current, ...await read(), kind, num })
  async function send(kind, num, text) {
    const { update, to } = await intent(kind, num)
    await call("mission_update", update)
    assert.equal(to.serverId, current.serverId)
    if (kind !== "task") assert.deepEqual(to, envelope.returnTo)
    queue({ agentId: to.agentId }, text, kind === "task")
    await edit(num, { kind: "next", next: "Verify queued message " + messages.length })
    await assert.rejects(intent(kind, num), /inspect/i)
  }
  async function assign(num, role, agentId, finding = "") {
    const reserved = await edit(num, { kind: "reserve", role })
    const { id } = reserved.attempts.at(-1)
    await edit(num, { kind: "bind", id, agentId })
    await send("task", num, role + " " + id + " " + reserved.target.task + " " + finding)
    await edit(num, { kind: "receipt", id })
    return id
  }
  const evidence = (summary) => ({ summary, link: "https://example.invalid/" + summary })
  const report = (num, id, summary) => edit(num, { kind: "report", id, evidence: evidence(summary) })
  const check = (num, id, result) => edit(num, { kind: "check", id, check: "test", result, evidence: evidence(result) })
  const [lib, doc, app] = project.missions.map((m) => m.num)
  const worker = await assign(lib, "worker", "author")
  const writer = await assign(doc, "worker", "writer")
  await report(lib, worker, "library")
  await assert.rejects(check(lib, worker, "passed"), /independent/)
  const first = await assign(lib, "reviewer", "critic")
  await report(doc, writer, "docs")
  assert.equal((await check(doc, writer, "passed")).status, "done")
  await report(lib, first, "empty-key-fails")
  await check(lib, first, "failed")
  await assert.rejects(check(lib, first, "passed"), /Rework/)
  const fix = await assign(lib, "worker", "author", (await get(lib)).evidence.at(-2).link)
  await report(lib, fix, "empty-key-fixed")
  await assign(lib, "reviewer", "critic")

  const reopened = new journal.constructor(openDatabase(home))
  t.after(() => reopened.db.close())
  current = reopened.bind(address("replacement"), owner.revision)
  call = session(reopened, current)
  await assert.rejects(former("mission_update", {
    num: lib, key: randomUUID(), revision: (await get(lib)).revision, change: { kind: "next", next: "Old owner" },
  }), /current coordinator/)
  const page = await call("project_list")
  assert.deepEqual(start(current, page), { resume: project.num })
  assert.equal(page.total, 1)
  const state = await read()
  assert.deepEqual(state.project.returnTo, request.returnTo)
  assert.equal(state.project.instructions, fields.instructions)
  assert.equal(state.project.missions[1].status, "done")
  const library = state.project.missions[0]
  assert.equal(library.owner.agentId, "author")
  assert.equal(library.reviewer.agentId, "critic")
  const review = library.attempts.at(-1)
  assert.equal(review.delivery, "received")
  await assert.rejects(edit(lib, { kind: "reserve", role: "reviewer" }), /blocked/)
  await report(lib, review.id, "review-pass")
  await assert.rejects(report(lib, review.id, "review-pass"), /active attempt/)
  const checked = await check(lib, review.id, "passed")
  assert.ok(checked.needsMergeDecision)
  const question = "Approve merge for plan " + checked.planRevision + "? " + JSON.stringify(checked.pr)
  await edit(lib, { kind: "questions", questions: [question] })
  await send("merge", lib, question)
  const blocked = async () => {
    assert.equal((await get(app)).status, "blocked")
    await assert.rejects(edit(app, { kind: "reserve", role: "worker" }), /blocked/)
  }
  await blocked()
  reopened.recordFixture(lib, "approve", approval(checked))
  await edit(lib, { kind: "questions", questions: [] })
  await blocked()
  reopened.recordFixture(lib, "closed", observation({ state: "closed" }))
  await blocked()
  const merged = observation()
  for (let i = 0; i < 2; i++) reopened.recordFixture(lib, "merged", merged)
  assert.ok((await get(lib)).mergeVerified)
  await blocked()
  const migration = await get(app)
  await send("launch", app, "Approve worker launch for plan " + migration.planRevision + "? " +
    JSON.stringify(migration.target))
  reopened.recordFixture(app, "launch", approval(migration))
  assert.equal((await get(app)).status, "ready")
  assert.equal((await get(app)).attempts.length, 0)
  const ordinary = session(new Journal(reopened.db), current)
  assert.equal((await ordinary("mission_get", { num: app })).mission.status, "blocked")
  const final = await read()
  const link = (a) => "paseo://h/" + encodeURIComponent(a.serverId) + "/agent/" + encodeURIComponent(a.agentId)
  const briefing = final.project.missions.map((m) =>
    "#" + m.num + " " + m.status + " " + [m.owner, m.reviewer].filter(Boolean).map(link).join(" ") + " " +
    m.evidence.map((e) => e.link).join(" ")).join("\n")
  await send("final", lib, "Fixture only. Mac launch manual. https://example.invalid/library/pull/42 " +
    merged.mergeCommit + "\n" + briefing)
  assert.deepEqual(messages.map((m) => m.agentId),
    ["coordinator", "author", "writer", "critic", "author", "critic", "requester", "requester", "requester"])
  assert.ok(messages[4].prompt.includes("empty-key-fails"))
  assert.equal(messages.filter((m) => m.prompt.includes("https://example.invalid/docs")).length, 1)
  assert.ok(messages.at(-1).prompt.includes("https://example.invalid/review-pass"))
  assert.ok(messages.at(-1).prompt.includes("paseo://h/ubuntu/agent/critic"))
  assert.equal(messages.at(-1).notifyOnFinish, false)
  await assert.rejects(intent("final", doc), /inspect/i)
  await edit(lib, { kind: "ack", generation: final.project.pending })
  const refreshed = (await read()).project
  assert.ok(refreshed.pending > refreshed.acknowledged)
  await edit(lib, { kind: "ack", generation: refreshed.pending })
  assert.equal((await read()).project.acknowledged, refreshed.pending)
  assert.throws(() => prepare({ action: "intent", owner: current, ...final, activity: [], kind: "final", num: lib }))
})

test("worker and reviewer questions follow separate operator decisions and never repeat after revocation", async t => {
  const { journal, owner } = fixture(t)
  const call = session(new Journal(journal.db), owner)
  const { project } = await call("project_create", {
    ...intake, missions: [{ ...intake.missions[0], launchRequired: true }],
  })
  const num = project.missions[0].num
  const ask = async role => prepare({
    action: "intent", owner, ...await call("project_list", { num: project.num }), num, kind: "launch", role,
  })
  const edit = async change => (await call("mission_update", {
    num, revision: review(journal, num).mission.revision, key: randomUUID(), change,
  })).mission
  const decide = (action, role) => answer(journal, review(journal, num), action, role)
  journal.recordFixture(num, "old", {
    ...approval(project.missions[0]), scope: { kind: "launch", role: "worker", target: project.missions[0].target },
  })
  await assert.rejects(ask("reviewer"))
  await call("mission_update", (await ask("worker")).update)
  decide("approve", "worker")
  const { id } = (await edit({ kind: "reserve", role: "worker" })).attempts[0]
  await edit({ kind: "bind", id, agentId: "author" })
  await edit({ kind: "receipt", id })
  const reported = await edit({ kind: "report", id, evidence: { summary: "Done", link: "https://example.invalid" } })
  assert.equal(reported.needsLaunchDecision, true)
  await assert.rejects(ask("worker"))
  await call("mission_update", (await ask("reviewer")).update)
  await assert.rejects(ask("reviewer"))
  decide("approve", "reviewer")
  assert.equal(review(journal, num).mission.needsLaunchDecision, false)
  decide("revoke", "reviewer")
  await assert.rejects(ask("reviewer"), /existing decision/)
  await assert.rejects(edit({ kind: "reserve", role: "reviewer" }), /blocked/)
})
