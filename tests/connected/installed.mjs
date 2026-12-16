// Explicit Ubuntu smoke test. Never target a daemon selected by the caller.
import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { promisify } from "node:util"
import { createHostClient } from "@getpaseo/client/node"
import { createViewer } from "../../client/proof.ts"
import { status } from "../../server/connected.ts"
import { openDatabase } from "../../server/database.ts"
import { Journal } from "../../server/journal.ts"
import { address, intake } from "../fixture.mjs"
import { audit, check, confirm, enroll, pair, signer } from "./approval.mjs"
import { install } from "./daemon.mjs"
import { journalFixture } from "./fixture.mjs"

const exec = promisify(execFile)
const id = "paseo-matron"

async function installed(t) {
  const daemon = await install(t)
  const { home, listen, file, clients, info } = daemon
  const j = new Journal(openDatabase(home))
  j.create(j.bind(address("coordinator"), 0), intake)
  const local = j.dashboard()
  j.db.close()
  const dashboard = (client, input = {}) => client.invokePluginRpc(id, "dashboard", input)
  for (let i = 0; i < 2; i++) {
    const client = createHostClient(listen, {
      clientId: randomUUID(), clientType: "cli", reconnect: { enabled: false },
      localCredential: () => file("local-credential"),
    })
    clients.push(client)
    await client.connect()
    assert.equal(client.getLastServerInfoMessage().serverId, info.serverId)
    assert.equal((await client.fetchAgents()).entries.length, 0)
    assert.deepEqual((await dashboard(client)).projects, local.projects)
  }

  return { ...daemon, dashboard, local }
}

test("installed legacy switch keeps separate viewer approval and follows a native answer", async t => {
  const f = await journalFixture(t)
  const { home, env, paseo, clients, load, dashboard, local } = await installed(t)
  const initial = f.counts()
  const { alice } = f
  const [viewer, other] = clients
  const switchJournal = input => viewer.invokePluginRpc(id, "journal.switch", input)
  const localScope = (await dashboard(viewer, { scopeOnly: true })).scope
  const enroll = await switchJournal({ scope: localScope, action: "pair", endpoint: f.base, account: alice.name })
  assert.equal(enroll.state, "pairing")
  const check = () => switchJournal({ scope: localScope, action: "check", ticket: enroll.ticket })
  assert.deepEqual(await check(), { state: "pending" })
  await alice.approve(enroll.code)
  const review = await check()
  assert.equal(review.state, "review")
  const { source } = review
  assert.equal(source.accountId, alice.id)
  assert.deepEqual((await dashboard(other)).projects, local.projects)
  const connected = await switchJournal({ scope: localScope, action: "confirm", ticket: review.ticket })
  assert.equal(connected.state, "changed")
  assert.equal(connected.mode, "connected")
  assert.equal(connected.scope, status(home).scope)
  const denied = { mode: "connected", state: "denied", scope: connected.scope }
  const traffic = []
  f.http.on("request", req => traffic.push(req.method + " " + req.url.split("/")[1]))
  for (const client of clients) {
    assert.deepEqual(await dashboard(client), denied)
    assert.deepEqual(await dashboard(client, { scopeOnly: true }), denied)
    assert.deepEqual(await dashboard(client, { scope: "default" }), denied)
    await assert.rejects(dashboard(client, { accountId: alice.id }))
    await assert.rejects(client.invokePluginRpc(id, "operator.execute", { token: "0".repeat(64) }))
  }
  assert.deepEqual(traffic, [])

  const rpc = (client, input) => client.invokePluginRpc(id, "viewer", input)
  const proof = await createViewer()
  const otherProof = await createViewer()
  const { scope } = denied
  for (const client of clients) {
    assert.deepEqual(await client.invokePluginRpc(id, "viewer.first", {
      action: "challenge", scope, session: randomUUID(),
    }), { state: "denied" })
  }
  assert.deepEqual(traffic, [])
  const pairing = await rpc(viewer, { scope, action: "start", publicKey: proof.publicKey })
  assert.equal(pairing.state, "pairing")
  assert.ok(pairing.expiresAt > Date.now())
  const { code, session } = pairing
  let seq = 0
  async function signed(action, id) {
    const request = { scope, session, seq: ++seq, action }
    if (id !== undefined) request.id = id
    return { ...request, signature: await proof.sign(scope, session, seq, action, id) }
  }
  assert.deepEqual(await rpc(viewer, await signed("claim")), { state: "pending" })
  await alice.approve(code)
  const claim = await signed("claim")
  let requestCount = traffic.length
  const wrongKey = await otherProof.sign(scope, session, claim.seq, claim.action)
  assert.deepEqual(await rpc(other, { ...claim, signature: wrongKey }), { state: "denied" })
  assert.deepEqual(await dashboard(other), denied)
  assert.equal(traffic.length, requestCount)
  const authorized = await rpc(viewer, claim)
  assert.equal(authorized.state, "ready")
  assert.equal("expiresAt" in authorized, false)
  assert.equal(authorized.view.kind, "projects")
  assert.equal(authorized.view.source.accountId, alice.id)
  assert.notEqual(authorized.view.source.deviceId, source.deviceId)
  assert.deepEqual(authorized.view.projects.map(p => p.id), [alice.project.id])
  requestCount = traffic.length
  assert.deepEqual(await rpc(other, claim), { state: "denied" })
  assert.equal(traffic.length, requestCount)
  assert.deepEqual(await dashboard(other), denied)
  const opened = await rpc(viewer, await signed("project", alice.project.id))
  assert.equal(opened.state, "ready")
  assert.equal(opened.view.project.id, alice.project.id)
  assert.deepEqual(opened.view.questions.map(q => q.id), [f.question.id])
  assert.deepEqual(opened.view.missions.map(m => m.id).sort(), [alice.mission.id, f.second.id].sort())
  const openedMission = await rpc(viewer, await signed("mission", alice.mission.id))
  assert.equal(openedMission.state, "ready")
  assert.equal(openedMission.view.mission.id, alice.mission.id)
  assert.deepEqual(openedMission.view.milestones.map(m => m.id), [f.milestone.id])
  assert.ok(!JSON.stringify(openedMission).includes("hidden-conversation"))
  assert.deepEqual(traffic.filter(request => request !== "GET me"), [
    "POST pair", "POST pair", "POST pair", "POST pair", "GET projects", "GET projects", "GET missions",
  ])
  traffic.length = 0

  // util-linux script supplies a private pseudo-terminal for read-only commands.
  async function read(kind, record) {
    const cmd = 'node --no-warnings --experimental-strip-types server/connection.ts "$PASEO_HOME" "$KIND" "$RECORD"'
    const { stdout } = await exec("script", ["-qefc", cmd, "/dev/null"], {
      env: { ...env, KIND: kind, RECORD: record.id },
    })
    return JSON.parse(stdout)
  }
  const before = await read("project", alice.project)
  const mission = await read("mission", alice.mission)
  assert.equal(mission.mission.id, alice.mission.id)
  assert.equal(mission.milestones[0].id, f.milestone.id)
  assert.equal(before.questions[0].id, f.question.id)
  assert.deepEqual(f.counts(), initial)
  await f.answer()
  const answered = f.counts()
  const dashboardRefresh = await rpc(viewer, await signed("project", alice.project.id))
  assert.equal(dashboardRefresh.state, "ready")
  assert.equal(dashboardRefresh.view.project.id, opened.view.project.id)
  assert.deepEqual(dashboardRefresh.view.missions, opened.view.missions)
  assert.deepEqual(dashboardRefresh.view.milestones, opened.view.milestones)
  assert.deepEqual(dashboardRefresh.view.questions, [])
  const refreshed = await read("project", alice.project)
  assert.deepEqual(refreshed.questions, [])
  assert.deepEqual(refreshed.missions.map(m => m.id).sort(), [alice.mission.id, f.second.id].sort())
  assert.equal(refreshed.project.id, alice.project.id)
  assert.deepEqual(refreshed.milestones, before.milestones)
  assert.deepEqual(traffic.filter(request => request !== "GET me"), [
    "GET projects", "GET missions", "POST items", "GET projects", "GET projects",
  ])
  assert.equal((await f.call(alice.token, "/coordinator")).convo_id, alice.convo)
  await alice.revoke(authorized.view.source.deviceId)
  assert.deepEqual(await rpc(viewer, await signed("project", alice.project.id)), { state: "denied" })
  assert.deepEqual(await rpc(viewer, await signed("projects")), { state: "denied" })
  await alice.revoke(source.deviceId)
  for (const client of clients) assert.deepEqual(await dashboard(client), denied)
  const logs = await paseo("plugin", "logs", id, "--json")
  assert.ok(!/alice|bob|Which edition|Draft ready|[0-9a-f]{64}|hidden-conversation/i.test(logs))
  for (const value of [code, session, claim.signature, enroll.code, enroll.ticket, review.ticket])
    assert.ok(!logs.includes(value))

  // Persist the remote choice across a real plugin reload, then return to SQLite over RPC.
  await load("reload")
  for (const client of clients) assert.deepEqual(await dashboard(client), denied)
  const preview = await switchJournal({ scope, action: "local" })
  assert.equal(preview.state, "local")
  assert.deepEqual(await dashboard(other), denied)
  const restored = await switchJournal({ scope, action: "confirm", ticket: preview.ticket })
  assert.equal(restored.state, "changed")
  assert.equal(restored.mode, "standalone")
  assert.notEqual(restored.scope, localScope)
  for (const client of clients) {
    assert.deepEqual((await dashboard(client)).projects, local.projects)
    assert.equal((await client.fetchAgents()).entries.length, 0)
  }
  assert.deepEqual(f.counts(), answered)
})

test("installed setup gives only its signer first access with one signed approval and one device", async t => {
  const f = await journalFixture(t, { signed: true })
  const { alice } = f
  const { home, info, clients, dashboard, local, paseo, load } = await installed(t)
  const { traffic, reads, pairs, devices, redacted } = audit(f)
  const initial = f.counts()
  const original = await devices()
  const localScope = (await dashboard(clients[0], { scopeOnly: true })).scope
  const target = { serverId: info.serverId, localScope, endpoint: f.base, account: alice.name }
  const [a, b] = await Promise.all(clients.map(client => signer(async (rpc, input) => {
    const reply = await client.invokePluginRpc(id, rpc.name, rpc.input.parse(input))
    redacted(reply)
    return rpc.output.parse(reply)
  }, target)))
  traffic.length = 0
  const proof = await a.prepare(pair)
  assert.deepEqual(traffic, [])
  const pending = await a.setup(proof)
  assert.equal(pending.state, "pairing")
  assert.equal((await b.setup(proof)).state, "error")
  assert.equal((await b.challenge(check(pending))).state, "error")
  assert.deepEqual(await a.act(check(pending)), { state: "pending" })
  await f.call(alice.token, "/pair/approve", { pair_code: pending.code, agent_name: "reader" }, 403)
  await alice.approve(pending.code)
  assert.deepEqual(await devices(), original)
  const review = await a.act(check(pending))
  assert.equal(review.state, "review")
  assert.notEqual(review.ticket, pending.ticket)
  assert.deepEqual((await dashboard(clients[1])).projects, local.projects)
  assert.equal(status(home).mode, "standalone")
  assert.equal((await devices()).length, original.length + 1)
  assert.equal((await b.challenge(confirm(review))).state, "error")
  const changed = await a.act(confirm(review))
  assert.equal(changed.state, "changed")
  const { first } = changed
  const { scope } = first
  assert.equal(scope, status(home).scope)
  assert.equal(first.publicKey, a.publicKey)
  assert.equal(first.deviceId, review.source.deviceId)
  assert.equal(traffic.includes("GET /projects"), false)
  const before = traffic.length
  const denied = { state: "denied" }
  for (const client of clients) {
    assert.deepEqual(await dashboard(client), { mode: "connected", state: "denied", scope })
    await assert.rejects(client.invokePluginRpc(id, "operator.execute", { token: "0".repeat(64) }))
  }
  assert.deepEqual(await a.read(first, 1, "claim"), denied)
  assert.deepEqual(await a.read(first, 1, "projects"), denied)
  assert.deepEqual(await b.first(await b.open(first)), denied)
  const open = await a.open(first)
  assert.equal(traffic.length, before)
  const ready = await a.first(open)
  assert.equal(ready.state, "ready")
  assert.equal("expiresAt" in ready, false)
  assert.deepEqual(ready.view.source, review.source)
  assert.deepEqual(ready.view.projects.map(p => p.id), [alice.project.id])
  const after = traffic.length
  assert.deepEqual(await b.first(open), denied)
  assert.deepEqual(await b.read(first, 2, "projects"), denied)
  assert.equal(traffic.length, after)
  assert.deepEqual(pairs, { starts: 1, approvals: 1, claims: 1 })
  assert.deepEqual(reads, [first.deviceId])
  assert.equal((await devices()).length, original.length + 1)
  const peer = await enroll(b, scope, alice)
  assert.notEqual(first.deviceId, peer.deviceId)
  assert.deepEqual(reads, [first.deviceId, peer.deviceId])
  assert.deepEqual(pairs, { starts: 2, approvals: 2, claims: 2 })
  assert.equal((await devices()).length, original.length + 2)
  const detail = await a.read(first, 2, "project", alice.project.id)
  assert.deepEqual(detail.view.questions.map(q => q.id), [f.question.id])
  assert.deepEqual(f.counts(), initial)
  const selected = await a.read(first, 3, "mission", alice.mission.id)
  assert.equal(selected.view.mission.project_id, alice.project.id)
  assert.deepEqual(selected.view.questions.map(q => q.id), [f.question.id])
  assert.deepEqual(f.counts(), initial)
  await f.reply()
  const answered = f.counts()
  for (const result of [await a.read(first, 4, "mission", alice.mission.id), await b.read(peer, 2, "mission", alice.mission.id)]) {
    assert.equal(result.view.mission.id, alice.mission.id)
    assert.deepEqual(result.view.questions, [])
    assert.deepEqual(result.view.milestones, selected.view.milestones)
    assert.ok(!JSON.stringify(result).includes("Fixture edition"))
  }
  await alice.revoke(first.deviceId)
  assert.deepEqual(await a.read(first, 5, "projects"), denied)
  assert.deepEqual(await b.read(peer, 3, "projects"), denied)
  assert.deepEqual(reads, [first.deviceId, peer.deviceId, first.deviceId, first.deviceId, first.deviceId, peer.deviceId])
  await alice.revoke(peer.deviceId)
  assert.deepEqual(await devices(), original)
  const logs = await paseo("plugin", "logs", id, "--json")
  redacted(logs)
  assert.ok(!/alice|bob|Which edition|Draft ready|[0-9a-f]{64}|hidden-conversation/i.test(logs))
  for (const value of [pending.code, first.session, open.signature, pending.ticket, review.ticket])
    assert.ok(!logs.includes(value))
  await load("reload")
  assert.deepEqual(await a.reserve(first), denied)
  assert.equal(status(home).scope, scope)
  for (const client of clients) assert.equal((await client.fetchAgents()).entries.length, 0)
  assert.deepEqual(f.counts(), answered)
})
