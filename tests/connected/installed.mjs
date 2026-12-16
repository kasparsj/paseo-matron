// Explicit Ubuntu smoke test. Never target a daemon selected by the caller.
import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { randomUUID } from "node:crypto"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import test from "node:test"
import { setTimeout as delay } from "node:timers/promises"
import { promisify } from "node:util"
import { createHostClient } from "@getpaseo/client/node"
import { createViewer } from "../../client/proof.ts"
import { status } from "../../server/connected.ts"
import { openDatabase } from "../../server/database.ts"
import { Journal } from "../../server/journal.ts"
import { address, intake } from "../fixture.mjs"
import { journalFixture } from "./fixture.mjs"

const exec = promisify(execFile)
const id = "paseo-matron"

test("installed plugin switches both ways, isolates dashboard viewers and follows a native answer", async t => {
  const f = await journalFixture(t)
  const root = mkdtempSync("/tmp/matron-installed-")
  const home = join(root, "daemon")
  const listen = join(root, "paseo.sock")
  const env = {
    PATH: process.env.PATH, HOME: root, TMPDIR: root, PASEO_HOME: home,
    CODEX_HOME: join(root, "codex"), npm_config_offline: "true",
  }
  mkdirSync(home, { mode: 0o700 })
  writeFileSync(join(home, "config.json"), JSON.stringify({
    pluginsEnabled: true, daemon: { listen, relay: { enabled: false } },
    features: { dictation: { enabled: false }, voiceMode: { enabled: false } },
  }))
  const file = name => readFileSync(join(home, name), "utf8").trim()
  const paseo = async (...args) => (await exec("paseo", [...args, "--home", home], { env, cwd: root })).stdout
  async function daemon(requireRelay) {
    // The CLI can report identity before the separate relay status query completes.
    for (let attempt = 0; attempt < 8; attempt++) {
      const info = JSON.parse(await paseo("daemon", "status", "--json"))
      if (info.connectedDaemon === "reachable" && info.serverId && (!requireRelay || info.relay)) {
        assert.equal(info.home, home)
        assert.equal(info.listen, listen)
        assert.equal(info.serverId, file("server-id"))
        return info
      }
      await delay(250)
    }
    throw Error("Could not verify the disposable daemon status")
  }
  const clients = []
  await paseo("daemon", "start", "--timeout", "45")
  t.after(async () => {
    await Promise.allSettled(clients.map(c => c.close()))
    await daemon(false)
    await paseo("daemon", "stop")
    rmSync(root, { recursive: true, force: true })
  })
  const info = await daemon(true)
  assert.equal(info.relay.enabled, false)
  assert.equal(info.daemonVersion, "0.19.2")
  assert.equal(JSON.parse(file("config.json")).pluginsEnabled, true)

  async function load(action) {
    await exec("npm", ["run", "typecheck"], { env })
    await paseo("plugin", action, action === "install" ? process.cwd() : id)
    const [row] = JSON.parse(await paseo("plugin", "ls", id, "--json"))
    assert.equal(row.path, process.cwd())
    assert.equal(row.status, "running")
  }
  await load("install")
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
  assert.ok(authorized.expiresAt > Date.now())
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
