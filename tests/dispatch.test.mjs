import assert from "node:assert/strict"
import test from "node:test"
import { address, approval, fixture, intake, mission, observation, pr, target } from "./fixture.mjs"
import { Journal } from "../server/journal.ts"
import { openDatabase } from "../server/database.ts"
import { Dispatch, decide, refreshPullRequest } from "../server/dispatch.ts"

function setup(t, plan = [mission("docs")]) {
  const { journal, home, owner } = fixture(t)
  const project = journal.create(owner, { ...intake, missions: plan })
  const num = plan.length
  const get = () => journal.dashboard().projects[0]
  const current = () => get().missions.at(-1)
  const attempt = () => current().attempts.at(-1)
  const update = (change) => journal.update(owner, { key: crypto.randomUUID(), num, revision: current().revision, change })
  const decision = (answer = "approved", m = current(), kind = "launch") => {
    const scope = kind === "launch" ? { kind, target: m.target, role: "worker" } : { kind, pr: m.pr }
    return decide(journal, m.num, { missionId: m.id, revision: m.planRevision, scope, answer }, m.revision)
  }
  const route = {
    serverId: target.serverId, workspaceId: target.workspaceId, runtime: target.runtime,
    workers: [], sends: [], capacity: true,
    async available() { return this.capacity },
    async create(agentId, key) {
      assert.equal(attempt().creation, "uncertain")
      assert.equal(attempt().dispatch.expectedAgentId, agentId)
      assert.equal(attempt().id, key)
      this.workers.push({ ...address(agentId), runtime: this.runtime, complete: true, empty: true, messages: [] })
      if (this.dropCreate) throw Error("lost reply")
      return agentId
    },
    async inspect() {
      if (this.offline) throw Error("offline")
      return structuredClone(this.workers[0])
    },
    async send(agentId, text, messageId) {
      assert.equal(current().owner.agentId, agentId)
      assert.equal(attempt().delivery, "uncertain")
      assert.equal(attempt().dispatch.messageId, messageId)
      assert.equal(current().target.task, text)
      this.sends.push(messageId)
      const w = this.workers[0]
      w.empty = false
      w.messages.push({ text, messageId, turnId: "turn" })
      if (this.dropSend) throw Error("lost reply")
    },
  }
  const reopen = () => {
    const j = new Journal(openDatabase(home))
    t.after(() => j.db.close())
    return new Dispatch(j, route)
  }
  return { journal, owner, project, route, num, decision, current, attempt, update, get, reopen }
}

test("lost creation and task replies survive restart, competing controllers and duplicate events", async t => {
  const { decision, reopen, route, get, update, current, attempt, num, owner } = setup(t)
  decision()
  const a = reopen()
  const id = a.reserve(owner, num, current().revision)
  assert.throws(() => a.reserve(owner, num, current().revision))
  route.dropCreate = true
  await a.advance(owner, num, id)
  assert.equal(attempt().creation, "uncertain")
  assert.equal(current().owner, null)
  route.offline = true
  await reopen().advance(owner, num, id)
  assert.equal(current().status, "blocked")
  assert.equal(route.sends.length, 0)
  route.offline = false
  route.dropSend = true
  await Promise.all([a.advance(owner, num, id), reopen().advance(owner, num, id)])
  assert.equal(attempt().delivery, "uncertain")
  for (const kind of ["failed", "receipt", "uncertain"])
    assert.throws(() => update({ kind, id }), /managed/i)
  const seen = get().pending
  const b = reopen()
  await b.reconcile(num, id)
  assert.equal(attempt().delivery, "received")
  assert.equal(attempt().dispatch.turnId, "turn")
  assert.equal(attempt().report, undefined)
  const event = { turnId: "turn", outcome: "completed" }
  await b.reconcile(num, id, { ...event, turnId: "different" })
  assert.equal(attempt().dispatch.outcome, undefined)
  await b.reconcile(num, id, event)
  const after = get().pending
  await b.reconcile(num, id, event)
  await a.advance(owner, num, id)
  assert.equal(get().pending, after)
  assert.equal(current().status, "active")
  assert.equal(route.workers.length, 1)
  assert.equal(route.sends.length, 1)
  update({ kind: "ack", generation: seen })
  assert.equal(get().acknowledged, seen)
  assert.ok(after > seen)
})

test("no default authority, agent assertions or fixture decisions for a managed launch", t => {
  const { journal, owner, num, decision, current, reopen, route, update } = setup(t)
  const d = reopen()
  const reserve = () => d.reserve(owner, num, current().revision)
  assert.throws(reserve, /blocked/)
  const fact = approval(current())
  for (const change of [{ kind: "approve" }, { kind: "decision", ...fact }, { kind: "observe", ...observation() }])
    assert.throws(() => update(change))
  journal.recordFixture(num, "fake", fact)
  assert.throws(reserve, /blocked/)
  decision("denied")
  assert.throws(reserve, /blocked/)
  const m = current()
  for (const patch of [{ serverId: "other" }, { workspaceId: "other" }, { task: "other" }, { runtime: "other" }]) {
    const scope = { ...fact.scope, target: { ...m.target, ...patch } }
    assert.throws(() => decide(journal, num, { missionId: m.id, revision: 1, scope, answer: "approved" }, m.revision), /scope/)
  }
  decision()
  assert.throws(() => decision("approved", m), /Stale/)
  route.serverId = "unknown"
  assert.throws(reserve, /route/)
  assert.equal(route.workers.length, 0)
})

test("capacity, lost create, revocation after binding and coordinator transfer keep one idle worker", async t => {
  const { decision, reopen, route, current, attempt, num, owner, journal, update } = setup(t)
  decision()
  const d = reopen()
  const id = d.reserve(owner, num, current().revision)
  route.capacity = false
  await d.advance(owner, num, id)
  assert.equal(attempt().creation, "pending")
  assert.match(current().reasons.join(), /capacity/)
  route.capacity = true
  route.dropCreate = true
  await d.advance(owner, num, id)
  await reopen().reconcile(num, id)
  assert.equal(attempt().creation, "bound")
  decision("revoked")
  await d.advance(owner, num, id)
  assert.equal(current().needsLaunchDecision, true)
  decision()
  update({ kind: "reachability", reachable: false })
  await d.advance(owner, num, id)
  update({ kind: "reachability", reachable: true })
  const next = journal.bind(address("replacement"), owner.revision)
  await assert.rejects(d.advance(owner, num, id), /coordinator/)
  route.available = async () => { decision("denied"); return true }
  await reopen().advance(next, num, id)
  assert.equal(route.workers.length, 1)
  assert.equal(route.sends.length, 0)
})

test("missing, partial, duplicated or contradictory worker history never permits another send", async t => {
  const { decision, reopen, route, current, attempt, num, owner } = setup(t)
  decision()
  const d = reopen()
  const id = d.reserve(owner, num, current().revision)
  route.dropSend = true
  await d.advance(owner, num, id)
  const w = route.workers[0]
  const [message] = w.messages
  for (const patch of [
    { serverId: "other" }, { workspaceId: "other" }, { runtime: "other" }, { agentId: "other" },
    { complete: false }, { messages: [] }, { messages: [message, message] },
    ...[{ messageId: "other" }, { text: "other" }, { turnId: "" }].map(p => ({ messages: [{ ...message, ...p }] })),
  ]) {
    route.workers[0] = { ...w, ...patch }
    await d.advance(owner, num, id)
    assert.equal(attempt().delivery, "uncertain")
  }
  assert.equal(route.sends.length, 1)
  assert.equal(current().status, "blocked")
})

for (const outcome of ["failed", "canceled", "completed"]) {
  test("accepted prompt needs independent delivery, turn and report evidence: " + outcome, async t => {
    const { decision, reopen, route, current, attempt, num, owner, update } = setup(t)
    decision()
    const d = reopen()
    const id = d.reserve(owner, num, current().revision)
    await d.advance(owner, num, id)
    assert.equal(attempt().dispatch.accepted, true)
    assert.equal(attempt().delivery, "received")
    assert.equal(current().checks[0].result, "pending")
    const report = () => update({ kind: "report", id, evidence: { summary: "Report", link: "https://example.invalid" } })
    assert.throws(report, /Managed/)
    await d.reconcile(num, id, { turnId: "turn", outcome })
    if (outcome !== "completed") {
      assert.throws(report, /Managed/)
      await d.reconcile(num, id, { turnId: "turn", outcome: "completed" })
      assert.equal(current().status, "blocked")
    } else {
      report()
      assert.equal(current().status, "active")
    }
    assert.equal(attempt().dispatch.outcome, outcome)
    assert.equal(route.sends.length, 1)
  })
}

const merged = {
  number: pr.number, head: { sha: pr.head }, base: { ref: pr.base, repo: { full_name: pr.repository } },
  state: "closed", merged: true, merged_at: "2026-12-16T00:00:00Z", merge_commit_sha: "b".repeat(40),
}
const read = (patch = {}) => async () => Response.json({ ...merged, ...patch })

function dependency(t) {
  const ctx = setup(t, [
    { ...mission("library"), pr },
    { ...mission("docs"), depends_on: [{ outcome: "library", gate: "pr_merged" }] },
  ])
  const { get, owner, journal, decision } = ctx
  const parent = () => get().missions[0]
  const change = change => journal.update(owner, { num: 1, revision: parent().revision, key: crypto.randomUUID(), change })
  const { id } = change({ kind: "reserve", role: "worker" }).attempts[0]
  const evidence = { summary: "Review", link: "https://example.invalid" }
  change({ kind: "bind", agentId: "library", id })
  change({ kind: "receipt", id })
  change({ kind: "report", evidence, id })
  change({ kind: "check", result: "passed", check: "test", evidence, id })
  decision("approved", parent(), "merge")
  return { ...ctx, parent }
}

test("fresh PR facts, scoped approvals and notifications never act as one another", async t => {
  const { journal, owner, route, parent, decision, current, num } = dependency(t)
  const d = new Dispatch(journal, route, read())
  const reserve = () => d.reserve(owner, num, current().revision)
  assert.throws(reserve, /blocked/)
  journal.recordFixture(1, "fake-merge", observation())
  decision()
  assert.throws(reserve, /blocked/)
  await refreshPullRequest(journal, 1, read())
  decision("revoked", parent(), "merge")
  assert.throws(reserve, /blocked/)
  decision("approved", parent(), "merge")
  const id = reserve()
  await d.advance(owner, num, id)
  assert.equal(parent().observations.length, 2)
  assert.equal(route.sends.length, 1)
  await d.advance(owner, num, id)
  assert.equal(route.sends.length, 1)
})

test("out of order rechecks cannot reinstate an old merge", async t => {
  const { journal, parent } = dependency(t)
  let release
  const delayed = new Promise(resolve => { release = resolve })
  const stale = refreshPullRequest(journal, 1, () => delayed)
  await refreshPullRequest(journal, 1, read({ merged: false, merged_at: null }))
  release(Response.json(merged))
  assert.equal(await stale, false)
  assert.equal(parent().observations.at(-1).state, "closed")
  assert.equal(parent().mergeVerified, false)
})

for (const [label, patch] of Object.entries({
  head: { head: { sha: "c".repeat(40) } }, number: { number: 7 }, base: { base: { ...merged.base, ref: "other" } },
  repository: { base: { ...merged.base, repo: { full_name: "other/library" } } },
  closure: { merged: false, merged_at: null }, missing: { merge_commit_sha: null }, unavailable: null,
})) {
  test("recheck immediately before send stops a changed PR: " + label, async t => {
    const { journal, owner, route, current, decision, num, attempt } = dependency(t)
    await refreshPullRequest(journal, 1, read())
    decision()
    let calls = 0
    const d = new Dispatch(journal, route, async () => {
      if (++calls === 1) return read()()
      if (!patch) throw Error("offline")
      return read(patch)()
    })
    const id = d.reserve(owner, num, current().revision)
    await d.advance(owner, num, id)
    assert.equal(calls, 2)
    assert.equal(attempt().creation, "bound")
    assert.equal(current().status, "blocked")
    assert.equal(route.sends.length, 0)
  })
}

test("no retry after an allocation with no evidence, or a worker used before send", async t => {
  const { decision, reopen, route, current, attempt, num, owner } = setup(t)
  decision()
  const d = reopen()
  const id = d.reserve(owner, num, current().revision)
  let calls = 0
  route.create = async () => { calls++; throw Error("allocation unknown") }
  await d.advance(owner, num, id)
  await reopen().advance(owner, num, id)
  assert.equal(calls, 1)
  assert.equal(attempt().creation, "uncertain")
  const w = { ...address(attempt().dispatch.expectedAgentId), runtime: route.runtime, complete: true, empty: true, messages: [] }
  route.workers.push(w)
  await d.reconcile(num, id)
  assert.equal(attempt().creation, "bound")
  route.available = async () => { w.empty = false; return true }
  await d.advance(owner, num, id)
  assert.equal(route.sends.length, 0)
  assert.equal(current().status, "blocked")
})

test("the local turn hook requires the bound agent, full page and exact message and turn", async t => {
  const { observeTurn } = await import("../server/local.ts")
  const { decision, reopen, route, current, attempt, num, owner, journal, get } = setup(t, [
    { ...mission("echo"), target: { ...target, runtime: "echo/basic" } },
  ])
  route.runtime = "echo/basic"
  decision()
  const d = reopen()
  const id = d.reserve(owner, num, current().revision)
  route.dropSend = true
  await d.advance(owner, num, id)
  const { agentId, dispatch: { messageId } } = attempt()
  const agent = { id: agentId, workspaceId: route.workspaceId, provider: "echo", model: "basic", cwd: "/trial" }
  const item = { type: "user_message", text: target.task, clientMessageId: messageId, messageId }
  const page = { agentId, entries: [{ item, turnId: "turn" }], gap: true }
  let reads = 0
  const paseo = {
    hosts: { list: async () => ({ self: { serverId: target.serverId } }) },
    workspaces: { ref: id => ({ refresh: async () => ({ id, workspaceDirectory: "/trial" }) }) },
    agents: { ref: () => ({
      refresh: async () => ({ agent }),
      timeline: { refetch: async () => { reads++; return page } },
    }) },
  }
  const event = { agent, turnId: "turn", outcome: { kind: "failed" } }
  await observeTurn(journal, paseo, { ...event, agent: { ...agent, id: "another" } })
  assert.equal(reads, 0)
  await observeTurn(journal, paseo, event)
  page.gap = false
  item.clientMessageId = "other"
  await observeTurn(journal, paseo, event)
  assert.equal(attempt().delivery, "uncertain")
  item.clientMessageId = messageId
  await observeTurn(journal, paseo, event)
  assert.equal(attempt().dispatch.outcome, "failed")
  assert.equal(current().status, "blocked")
  const pending = get().pending
  await observeTurn(journal, paseo, event)
  assert.equal(get().pending, pending)
  assert.equal(reads, 3)
})

test("SDK acceptance without a matching task stays uncertain and cannot be resent", async t => {
  const { decision, reopen, route, current, attempt, num, owner } = setup(t)
  decision()
  const d = reopen()
  const id = d.reserve(owner, num, current().revision)
  route.send = async (_, text, messageId) => { route.sends.push({ text, messageId }) }
  await d.advance(owner, num, id)
  assert.equal(attempt().dispatch.accepted, true)
  assert.equal(attempt().delivery, "uncertain")
  await reopen().advance(owner, num, id)
  assert.equal(current().status, "blocked")
  assert.equal(route.sends.length, 1)
})

test("reopening Phase 1 fixture records preserves data without granting launch authority", t => {
  const { home, journal, owner } = fixture(t)
  const [m] = journal.create(owner, { ...intake, missions: [{ ...mission("docs"), launchRequired: true }] }).missions
  const fact = approval(m)
  journal.recordFixture(m.num, "consent", fact)
  const live = new Journal(openDatabase(home))
  t.after(() => live.db.close())
  const stored = live.dashboard().projects[0].missions[0]
  assert.deepEqual(stored.decisions, [fact])
  assert.equal(stored.status, "blocked")
  assert.throws(() => live.update(owner, {
    num: m.num, revision: stored.revision, key: "reserve", change: { kind: "reserve", role: "worker" },
  }), /blocked/)
  assert.throws(() => decide(live, m.num, { ...fact, missionId: m.id }, stored.revision), /provenance/)
})

test("the local SDK adapter checks origin and directory and can recover a closed unused worker", async () => {
  const { localTransport } = await import("../server/local.ts")
  const agent = {
    id: "worker", workspaceId: "lab", provider: "echo", model: "basic", cwd: "/other",
    status: "closed", pendingPermissions: [],
  }
  const route = localTransport({
    hosts: { list: async () => ({ self: { serverId: "ubuntu" } }) },
    workspaces: { ref: id => ({ refresh: async () => ({ id, workspaceDirectory: "/trial" }) }) },
    agents: { ref: () => ({
      refresh: async () => ({ agent }),
      timeline: { refetch: async () => ({ agentId: agent.id, entries: [] }) },
    }) },
  }, { serverId: "ubuntu", workspaceId: "lab", runtime: "echo/basic" })
  assert.equal(await route.inspect("worker"), null)
  agent.cwd = "/trial"
  assert.equal((await route.inspect("worker")).empty, true)
  agent.lastUserMessageAt = new Date().toISOString()
  assert.equal((await route.inspect("worker")).empty, false)
})

test("the Codex transport requests auto and refuses to bind a changed or unknown mode", async () => {
  const { localTransport } = await import("../server/local.ts")
  const agent = {
    id: "worker", workspaceId: "lab", provider: "codex", model: "gpt-6-luna", cwd: "/trial",
    status: "idle", pendingPermissions: [], currentModeId: "auto",
  }
  const route = localTransport({
    hosts: { list: async () => ({ self: { serverId: "ubuntu" } }) },
    workspaces: { ref: id => ({
      refresh: async () => ({ id, workspaceDirectory: "/trial" }),
      agents: { create: async ({ config }) => {
        assert.deepEqual(config, { provider: "codex/gpt-6-luna", modeId: "auto" })
        return agent
      } },
    }) },
    agents: { ref: () => ({
      refresh: async () => ({ agent }),
      timeline: { refetch: async () => ({ agentId: agent.id, entries: [] }) },
    }) },
  }, { serverId: "ubuntu", workspaceId: "lab", runtime: "codex/gpt-6-luna" })
  assert.equal(await route.create(agent.id, "key"), agent.id)
  assert.equal((await route.inspect(agent.id)).empty, true)
  for (const mode of ["full-access", null]) {
    agent.currentModeId = mode
    assert.equal(await route.inspect(agent.id), null)
  }
})
