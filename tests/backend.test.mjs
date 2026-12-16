import { viewers } from "../server/viewer.ts"
import { createViewer } from "../client/proof.ts"
import test from "node:test"
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { chmodSync, readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { fixture, intake } from "./fixture.mjs"
import { backend, origin } from "../server/backend.ts"
import { connect, readConnected, status, switchStandalone } from "../server/connected.ts"
import { openDatabase } from "../server/database.ts"
import { answer, execute, grant, review } from "../server/actions.ts"
import { refreshPullRequest } from "../server/dispatch.ts"
import { Journal } from "../server/journal.ts"
import { dashboardRpc } from "../shared/dashboard.ts"
import contribute from "../index.server.ts"

const endpoint = "https://fixture.invalid"
const user = { id: 8, name: "fixture" }
const credential = "a".repeat(64)
const project = { id: "pj_0123456789abcdef", num: 1, title: "Native", state: "open", status: null, user_id: 8 }
const mission = { ...project, id: "ms_0123456789abcdef", project_id: project.id, num: 2 }

function setup(t) {
  const local = fixture(t)
  const { home, journal, owner } = local
  journal.create(owner, intake)
  const responses = {
    "/pair/start": { pair_code: "1234-5678", poll_token: "b".repeat(64), expires_in: 60 },
    "/pair/claim": { status: "approved", token: credential, device_id: 9 },
    "/me": { user },
    "/projects": { projects: [project] },
    ["/missions/" + mission.id]: { mission },
  }
  const calls = []
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const path = new URL(url).pathname
    assert.equal(url, endpoint + path)
    assert.equal(init.redirect, "error")
    calls.push([path, init.method])
    if (path.startsWith("/pair/")) assert.equal(init.headers.authorization, undefined)
    else {
      assert.equal(init.method, "GET")
      assert.equal(init.headers["cache-control"], "no-cache, no-store")
      assert.equal(init.headers.authorization, "Bearer " + credential)
      assert.equal(init.body, undefined)
    }
    const result = responses[path]
    return result instanceof Response ? result : Response.json(result)
  })
  const pair = (confirm = async () => true) =>
    connect(home, endpoint, user.name, async code => assert.equal(code, "1234-5678"), confirm)
  return { ...local, responses, calls, pair, path: join(home, "paseo-matron/backend/current.json") }
}

test("explicit enrollment, private storage, fixed GET paths and sanitized failures", async t => {
  const { home, calls, pair, path, responses } = setup(t)
  assert.equal(backend(home).mode, "standalone")
  assert.equal(calls.length, 0)
  for (const bad of ["http://example.org", "https://a@b", endpoint + "/path", endpoint + "?x", endpoint + "#"])
    assert.throws(() => origin(bad))
  const source = await pair()
  assert.deepEqual(source, { endpoint, account: user.name, accountId: 8, deviceId: 9 })
  assert.equal(statSync(path).mode & 0o777, 0o600)
  const list = await readConnected(home, "projects")
  assert.equal(list.projects[0].id, project.id)
  assert.ok(!JSON.stringify([list, status(home)]).includes(credential))
  assert.deepEqual(calls.filter(([, method]) => method !== "GET"), [["/pair/start", "POST"], ["/pair/claim", "POST"]])
  const prior = calls.length
  await assert.rejects(readConnected(home, "mission", "../devices"))
  await assert.rejects(readConnected(home, "project", mission.id))
  assert.equal(calls.length, prior)
  responses["/me"] = { user: { ...user, id: 7 } }
  await assert.rejects(readConnected(home, "projects"), /mismatch/)
  assert.equal(calls.length, prior + 1)
  responses["/me"] = new Response(credential, { status: 401 })
  await assert.rejects(readConnected(home, "projects"), { message: "Journal access denied" })
  const saved = JSON.parse(readFileSync(path))
  for (const patch of [{ endpoint: "https://other.invalid" }, { deviceId: 1 }, { token: "c".repeat(64) }]) {
    writeFileSync(path, JSON.stringify({ ...saved, ...patch }))
    await assert.rejects(readConnected(home, "projects"), /configuration/)
    assert.throws(() => openDatabase(home), /configuration/)
  }
  assert.equal(calls.length, prior + 2)
  writeFileSync(path, JSON.stringify(saved))
  chmodSync(path, 0o644)
  assert.throws(() => status(home), /configuration/)
  unlinkSync(path)
  assert.throws(() => openDatabase(home), /configuration/)
})

test("unknown native fields cannot imply authority, access or an empty waiting list", async t => {
  const { home, pair, responses } = setup(t)
  await pair()
  const path = "/missions/" + mission.id
  responses[path] = { mission: { ...mission, readiness: true }, grants: ["launch"], continuation: { ready: true } }
  const view = await readConnected(home, "mission", mission.id)
  assert.equal(view.questions, null)
  assert.equal(view.milestones, null)
  assert.equal(view.mission.status, null)
  assert.doesNotMatch(JSON.stringify(view), /continuation|ready|grant|launch/)
  for (const patch of [{ user_id: 2 }, { id: "ms_aaaaaaaaaaaaaaaa" }]) {
    responses[path] = { mission: { ...mission, ...patch } }
    await assert.rejects(readConnected(home, "mission", mission.id), /Unexpected Journal record/)
  }
})

test("nested tracker records must belong to a visible mission in the requested view", async t => {
  const { home, pair, responses } = setup(t)
  await pair()
  const foreign = "ms_aaaaaaaaaaaaaaaa"
  const item = { id: "it_0123456789abcdef", num: 3, title: "Other", kind: "question",
    awaiting: "user", state: "open", mission_id: foreign }
  const milestone = { ...item, id: "ml_0123456789abcdef", kind: "progress" }
  for (const extra of [{ needs_you: [item] }, { recent_milestones: [milestone] }]) {
    responses["/projects/" + project.id] = { project, missions: [mission], ...extra }
    await assert.rejects(readConnected(home, "project", project.id), /Unexpected Journal record/)
  }
  responses["/missions/" + mission.id] = { mission, items: [item] }
  await assert.rejects(readConnected(home, "mission", mission.id), /Unexpected Journal record/)
})

test("a concurrent SQLite reader cannot split backend selection and grant invalidation", async t => {
  const { home, pair, journal } = setup(t)
  const token = grant(journal, review(journal, 1), "dispatch")
  const reader = openDatabase(home)
  try {
    await pair(async () => {
      reader.exec("BEGIN; SELECT * FROM operator_grants")
      return true
    })
  } finally {
    reader.close()
  }
  switchStandalone(home)
  const restored = new Journal(openDatabase(home))
  t.after(() => restored.db.close())
  await assert.rejects(execute(restored, {}, token), /grant/)
})

test("the final switch check catches a reservation made during approval", async t => {
  const { home, journal, owner, pair } = setup(t)
  await assert.rejects(pair(async () => {
    journal.update(owner, { num: 1, key: "reserve", revision: 1, change: { kind: "reserve", role: "worker" } })
    return true
  }), /pending/)
  assert.equal(status(home).pending.length, 1)
  assert.equal(backend(home).mode, "standalone")
})

test("late PR replies, approvals, grants, CLI and hooks stay outside the new generation", async t => {
  const { home, journal, pair, calls, owner } = setup(t)
  const old = process.env.PASEO_HOME
  process.env.PASEO_HOME = home
  t.after(() => {
    if (old === undefined) delete process.env.PASEO_HOME
    else process.env.PASEO_HOME = old
  })
  const handlers = {}, hooks = {}
  const server = {
    handle: (rpc, run) => { handlers[rpc.name] = run },
    addHook: (name, run) => { hooks[name] = run },
  }
  const close = contribute(server)
  t.after(close)
  const { promise, resolve } = Promise.withResolvers()
  const late = refreshPullRequest(journal, 1, () => promise)
  const snapshot = journal.dashboard()
  const reviewed = review(journal, 2)
  const token = grant(journal, reviewed, "dispatch")
  await pair()
  const before = calls.length
  const deny = { mode: "connected", state: "denied", scope: status(home).scope }
  assert.deepEqual(handlers.dashboard({}, {}), deny)
  assert.equal(await hooks["agent.open.before"]({ request: owner }, {}), undefined)
  await hooks["agent.turn.after"]({}, {})
  await assert.rejects(handlers["operator.execute"]({ token }, {}), /backend changed/)
  assert.throws(() => answer(journal, reviewed, "approve", "worker"), /backend changed/)
  assert.throws(() => grant(journal, reviewed, "resume"), /backend changed/)
  for (const args of [["bind.ts", "lab", "new", "1"], ["operator.ts", "2", "review"]]) {
    const cli = spawnSync(process.execPath, ["--experimental-strip-types", "server/" + args[0], home, ...args.slice(1)],
      { encoding: "utf8" })
    assert.notEqual(cli.status, 0)
    assert.match(cli.stderr, /Standalone Journal unavailable/)
  }
  const connected = {}
  t.after(contribute({ handle: (rpc, run) => { connected[rpc.name] = run }, addHook() {} }))
  assert.deepEqual(Object.keys(connected).sort(), [
    "dashboard", "journal.setup", "journal.switch", "operator.execute", "viewer", "viewer.first",
  ])
  assert.deepEqual(connected.dashboard({}, {}), deny)
  assert.equal(dashboardRpc.output.safeParse({ ...deny, projects: [] }).success, false)
  assert.equal(dashboardRpc.input.safeParse({ account: user.name }).success, false)
  assert.equal(calls.length, before)
  switchStandalone(home)
  resolve(new Response(null, { status: 503 }))
  await assert.rejects(late, /backend changed/)
  const fresh = new Journal(openDatabase(home))
  t.after(() => fresh.db.close())
  assert.deepEqual(fresh.dashboard(), snapshot)
  await assert.rejects(execute(fresh, {}, token), /grant/)
  assert.throws(() => journal.dashboard(), /backend changed/)
})

test("only a successful new viewer displaces the least recently used approved session", async t => {
  const { home, pair } = setup(t)
  await pair()
  const { scope } = backend(home)
  const service = viewers(home, scope)
  t.after(service.close)
  async function start() {
    const key = await createViewer()
    const { session } = await service.handle({ scope, action: "start", publicKey: key.publicKey })
    assert.ok(session)
    let seq = 0
    return async action => {
      const signature = await key.sign(scope, session, ++seq, action)
      return (await service.handle({ scope, session, seq, action, signature })).state
    }
  }
  const clients = []
  for (let i = 0; i < 16; i++) {
    const send = await start()
    assert.equal(await send("claim"), "ready")
    clients.push(send)
  }
  const next = await start()
  assert.equal(await clients[0]("projects"), "ready")
  assert.equal(await next("claim"), "ready")
  assert.equal(await clients[1]("projects"), "denied")
  assert.equal(await clients[0]("projects"), "ready")
})
