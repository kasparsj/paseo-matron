import test from "node:test"
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { writeFileSync } from "node:fs"
import { fixture, intake, mission, pr, address } from "./fixture.mjs"
import { review, answer, grant, execute } from "../server/actions.ts"
import { Journal } from "../server/journal.ts"
import { openDatabase } from "../server/database.ts"
import { prepare } from "../skills/paseo-matron-coordinator/scripts/prepare.mjs"

function setup(t, overrides = {}) {
  const { home, journal: fixtureJournal, owner } = fixture(t)
  const journal = new Journal(fixtureJournal.db)
  writeFileSync(home + "/server-id", "ubuntu")
  const target = { ...mission("test").target, runtime: "codex/gpt-6-luna", ...overrides }
  journal.create(owner, { ...intake, missions: [{ ...mission("test"), target, pr }] })
  const read = () => review(journal, 1)
  const decide = (action, scope = "worker") => answer(journal, read(), action, scope)
  const workers = [], entries = []
  const workspace = { id: "lab", workspaceDirectory: "/tmp/example" }
  const paseo = {
    hosts: { list: async () => ({ self: { serverId: "ubuntu" } }) },
    workspaces: { ref: () => ({
      refresh: async () => workspace,
      agents: { create: async ({ agentId, config }) => {
        assert.deepEqual(config, { provider: "codex/gpt-6-luna", modeId: "auto" })
        workers.push(agentId)
        if (paseo.dropCreate) throw Error("lost create")
        return { id: agentId }
      } },
    }) },
    agents: { ref: id => ({
      refresh: async () => ({ agent: { id, workspaceId: "lab", provider: "codex", model: "gpt-6-luna",
        currentModeId: "auto", pendingPermissions: [], status: "idle", cwd: workspace.workspaceDirectory } }),
      timeline: { refetch: async () => ({ agentId: id, entries }) },
      send: async (text, { messageId }) => {
        assert.equal(id, workers[0])
        entries.push({ turnId: "turn", item: { type: "user_message", text, messageId, clientMessageId: messageId } })
        if (paseo.dropSend) throw Error("lost send")
      },
    }) },
  }
  const run = command => execute(journal, paseo, grant(journal, read(), command))
  return { journal, home, owner, read, decide, workers, entries, paseo, run }
}

test("operator reviews exact revision, owner and scope. No piped decisions or stale approvals", t => {
  const { journal, home, read, decide, owner } = setup(t)
  const cli = (...args) => spawnSync(process.execPath, ["--experimental-strip-types", "server/operator.ts", home, "1", ...args],
    { input: "approve worker\n", encoding: "utf8" })
  const result = cli("review")
  assert.equal(result.status, 0, result.stderr)
  assert.equal(JSON.parse(result.stdout).mission.id, read().mission.id)
  assert.notEqual(cli("approve", "worker").status, 0)
  assert.equal(read().mission.decisions.length, 0)
  const original = read()
  const changed = structuredClone(original)
  changed.mission.target.task = "unreviewed"
  assert.throws(() => answer(journal, changed, "approve", "worker"), /scope/)
  decide("deny")
  assert.throws(() => answer(journal, original, "approve", "worker"), /Stale/)
  decide("approve", "merge")
  decide("approve", "reviewer")
  assert.equal(read().mission.needsLaunchDecision, true)
  assert.equal(read().mission.mergeVerified, false)
  const prior = read()
  journal.bind(address("other"), owner.revision)
  assert.throws(() => answer(journal, prior, "approve", "worker"), /coordinator/)
  decide("revoke", "merge")
  assert.equal(read().mission.needsMergeDecision, true)
})

test("one-use operator actions reject guesses, stale grants, denial and unqualified routes", async t => {
  const { journal, read, decide, workers, paseo, run } = setup(t)
  await assert.rejects(execute(journal, paseo, "f".repeat(64)), /grant/)
  decide("approve")
  const token = grant(journal, read(), "dispatch")
  decide("deny")
  await assert.rejects(execute(journal, paseo, token), /Stale/)
  await assert.rejects(execute(journal, paseo, token), /grant/)
  await assert.rejects(run("dispatch"), /blocked/)
  assert.equal(workers.length, 0)
  for (const patch of [{ serverId: "mac" }, { runtime: "codex/other" }, { runtime: "fixture" }]) {
    const other = setup(t, patch)
    other.decide("approve")
    await assert.rejects(other.run("dispatch"), /route/)
    assert.equal(other.workers.length, 0)
  }
})

test("lost replies, plugin reload, inspection, revocation and explicit resume never duplicate an opening", async t => {
  const { home, journal, owner, read, decide, workers, entries, paseo, run } = setup(t)
  decide("approve")
  paseo.dropCreate = paseo.dropSend = true
  const token = grant(journal, read(), "dispatch")
  const results = await Promise.allSettled([execute(journal, paseo, token), execute(journal, paseo, token)])
  assert.equal(results.filter(r => r.status === "fulfilled").length, 1)
  assert.equal(read().mission.attempts[0].creation, "uncertain")
  const fresh = new Journal(openDatabase(home))
  t.after(() => fresh.db.close())
  await execute(fresh, paseo, grant(journal, read(), "recover"))
  assert.equal(read().mission.attempts[0].creation, "bound")
  assert.equal(entries.length, 0)
  const [project] = fresh.dashboard(owner).projects
  assert.throws(() => prepare({
    action: "intent", kind: "task", owner, project, activity: fresh.history(owner, project.num), num: 1,
  }), /manual attempt/)
  assert.throws(() => fresh.update(owner, {
    num: 1, revision: read().mission.revision, key: "manual", change: { kind: "reserve", role: "worker" },
  }), /already assigned/)
  await assert.rejects(run("dispatch"), /already assigned/)
  decide("revoke")
  await assert.rejects(run("resume"), /blocked/)
  assert.equal(entries.length, 0)
  decide("approve")
  await run("resume")
  assert.equal(read().mission.attempts[0].delivery, "uncertain")
  await run("recover")
  await run("resume")
  assert.equal(read().mission.attempts[0].delivery, "received")
  assert.equal(read().mission.attempts.length, 1)
  assert.equal(workers.length, 1)
  assert.equal(entries.length, 1)
})

test("grants expire, cannot cross ownership changes and accept no RPC scope or consent", async t => {
  const { journal, read, decide, owner, workers, paseo } = setup(t)
  const { operatorRpc } = await import("../shared/dashboard.ts")
  decide("approve")
  const expired = grant(journal, read(), "dispatch")
  journal.db.exec("UPDATE operator_grants SET expires=0")
  await assert.rejects(execute(journal, paseo, expired), /expired/)
  const token = grant(journal, read(), "dispatch")
  for (const extra of [{ action: "dispatch" }, { approved: true }, { num: 2 }, { source: "operator" }])
    assert.equal(operatorRpc.input.safeParse({ token, ...extra }).success, false)
  journal.bind(address("replacement"), owner.revision)
  await assert.rejects(execute(journal, paseo, token), /Stale/)
  assert.equal(workers.length, 0)
})

test("live SDK event shapes trigger only a new scoped GET, never a launch or a merge decision", async t => {
  const { notifications } = await import("../server/notifications.ts")
  const { journal, read, decide, workers } = setup(t)
  const url = "https://github.com/example/library/pull/42"
  const listeners = {}
  let released = 0, subscriptions = 0, requests = 0
  function channel(key) {
    subscriptions++
    return {
      ready: Promise.resolve(),
      subscribe(observer) { listeners[key] = observer },
      async release() { released++ },
    }
  }
  const sdk = {
    observeEvents(events) {
      assert.deepEqual(events, ["checkout_status_update"])
      return channel("checkout")
    },
    workspaces: { list: async () => ({ subscription: channel("directory") }) },
  }
  let head = pr.head
  const calls = []
  const watch = notifications(journal, async (address, init) => {
    requests++
    calls.push([address, init.method, init.redirect])
    return Response.json({
      number: 42, head: { sha: head }, base: { ref: "main", repo: { full_name: "example/library" } },
      state: "closed", merged: true, merged_at: "2026-12-16T00:00:00Z", merge_commit_sha: "b".repeat(40),
    })
  })
  watch.start(sdk)
  watch.start(sdk)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(subscriptions, 2)
  const checkout = url => listeners.checkout.update({
    type: "checkout_status_update", payload: { prStatus: { status: { url, isMerged: false } } },
  })
  checkout(url)
  assert.equal(requests, 0)
  decide("approve", "merge")
  checkout(url + "0")
  checkout(url.replace("github.com", "example.invalid"))
  assert.equal(requests, 0)
  checkout(url)
  checkout(url)
  assert.ok(read().mission.checkingPr)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(read().mission.mergeVerified, true)
  assert.equal(read().mission.observations.length, 1)
  head = "c".repeat(40)
  const workspace = { githubRuntime: { pullRequest: { url, isMerged: true } } }
  listeners.directory.update({ type: "workspace_update", payload: { kind: "upsert", workspace } })
  assert.equal(read().mission.mergeVerified, false)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(read().mission.observations.at(-1).state, "unknown")
  listeners.directory.snapshot({ entries: [workspace] })
  await watch.stop()
  assert.equal(released, 2)
  checkout(url)
  assert.equal(requests, 4)
  for (const call of calls) assert.deepEqual(call, ["https://api.github.com/repos/example/library/pulls/42", "GET", "error"])
  assert.equal(read().mission.decisions.length, 1)
  assert.equal(workers.length, 0)
})

test("reapproval cannot revive a dispatch paused before creation or send", async t => {
  for (const step of ["create", "send"]) {
    const { read, decide, workers, entries, paseo, run } = setup(t)
    decide("approve")
    const ref = paseo.workspaces.ref
    let changed = false
    paseo.workspaces.ref = id => {
      const workspace = ref(id)
      return { ...workspace, async refresh() {
        if (!changed && (step === "create" || workers.length)) {
          changed = true
          decide("revoke")
          decide("approve")
        }
        return workspace.refresh()
      } }
    }
    await run("dispatch")
    assert.equal(changed, true)
    assert.equal(workers.length, step === "create" ? 0 : 1)
    assert.equal(entries.length, 0)
    assert.equal(read().mission.attempts[0].delivery, "pending")
    await run("resume")
    assert.equal(workers.length, 1)
    assert.equal(entries.length, 1)
    assert.equal(read().mission.attempts.length, 1)
  }
})

test("an older empty recovery read cannot undo a verified opening task", async t => {
  const { read, decide, entries, paseo, run } = setup(t)
  decide("approve")
  paseo.dropSend = true
  await run("dispatch")
  const ref = paseo.agents.ref
  const started = Promise.withResolvers()
  const finish = Promise.withResolvers()
  paseo.agents.ref = id => {
    const agent = ref(id)
    agent.timeline.refetch = async () => {
      started.resolve()
      await finish.promise
      return { agentId: id, entries: [] }
    }
    return agent
  }
  const delayed = run("recover")
  await started.promise
  paseo.agents.ref = ref
  await run("recover")
  const verified = read().mission
  assert.equal(verified.attempts[0].delivery, "received")
  finish.resolve()
  await delayed
  assert.deepEqual(read().mission, verified)
  assert.equal(entries.length, 1)
})
