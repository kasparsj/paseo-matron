import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { randomBytes } from "node:crypto"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { pathToFileURL } from "node:url"

const pin = "e407d2d0f0d8b77823520d0ef4d4fa6c7e6200e3"
const root = process.env.JOURNAL_CHECKOUT
function upstream(file) {
  return import(pathToFileURL(join(root, file)))
}

export async function server(t, ttlMs, signed = false) {
  assert.ok(root, "Set JOURNAL_CHECKOUT to a disposable public checkout")
  const git = (...args) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8" }).trim()
  assert.equal(git("rev-parse", "HEAD"), pin)
  assert.equal(git("status", "--porcelain"), "", "Use a clean public checkout")
  const { startTestServer } = await upstream("test/helpers.js")
  const { makePairStore } = await upstream("src/pairing.js")
  const approval = signed && await upstream("test/approval-helpers.js")
  const mediaDir = mkdtempSync(join(tmpdir(), "journal-media-"))
  t.after(() => rmSync(mediaDir, { recursive: true, force: true }))
  const s = await startTestServer({
    ...(signed && { tokenKey: approval.TEST_TOKEN_KEY, publicUrl: approval.TEST_PUBLIC_URL }),
    bind: "127.0.0.1", pairs: makePairStore({ ttlMs }), mediaDir, preapproveKey: randomBytes(32).toString("hex"),
  })
  t.after(() => s.close())

  async function call(token, path, body, expected = 200, method = body ? "POST" : "GET") {
    const { status, json } = await s.http(path, { method, token, body })
    assert.equal(status, expected, method + " " + path.split("/")[1] + " returned " + status)
    return json
  }
  const { createUser, createClientDevice } = await upstream("src/auth.js")
  async function client(name) {
    const { id } = await createUser(s.db, name, signed ? approval.TEST_PASSWORD : "fixture")
    const { token } = createClientDevice(s.db, id, name + "-client")
    const approve = code => call(token, "/pair/approve", { pair_code: code, agent_name: "reader" })
    const revoke = device => call(token, "/devices/" + device + "/revoke", {})
    return { name, id, token, approve, revoke }
  }
  async function enableSigning({ name, id, token }) {
    const { secret } = await approval.enableTwoFactor(s, token)
    const key = await approval.enrolKeyByPassword(s, { token, userId: id, secret })
    const sign = subject => approval.signAccount(s, { token, key, subject, user: name })
    const approve = async code => call(token, "/pair/approve", {
      pair_code: code, agent_name: "reader", approval: await sign({ op: "pair_bridge", code, name: "reader" }),
    })
    const revoke = async device => call(token, "/devices/" + device + "/revoke", {
      approval: await sign({ op: "revoke_device", device: String(device) }),
    })
    return { approve, revoke }
  }
  return { enableSigning, db: s.db, base: s.base, http: s.server, client, call }
}

export async function journalFixture(t, { signed = false } = {}) {
  const { enableSigning, db, base, http, call, client } = await server(t, undefined, signed)
  const { createAgent } = await upstream("src/auth.js")
  const { makeWsClient } = await upstream("test/helpers.js")
  const { pinDevicePrivate } = await upstream("src/db.js")
  const { insertIntegration, newIntegrationToken, hashIntegrationToken } = await upstream("src/integrations.js")
  const { setIntegrationsEnabled } = await upstream("src/integration-api.js")

  async function register(token, viewer, convo) {
    const ws = await makeWsClient(base, { token, cursor: null })
    await ws.waitFor(f => f.op === "hello_ok")
    ws.send({ op: "convo_upsert", convo_id: convo, title: convo, session_state: "waiting" })
    await viewer.waitFor(f => f.type === "convo_meta" && f.convo_id === convo)
    ws.close()
  }
  async function seed(name) {
    const user = await client(name)
    const native = createAgent(db, user.id, name + "-agent").token
    const viewer = await makeWsClient(base, { token: user.token, cursor: null })
    await viewer.waitFor(f => f.op === "hello_ok")
    const convo = name + "-original"
    await register(native, viewer, convo)
    await call(user.token, "/coordinator", { convo_id: convo }, 200, "PUT")
    const { project } = await call(user.token, "/projects", { title: name + " release" }, 201)
    const { mission } = await call(native, "/missions", {
      title: name + " guide", project: project.id, convo_id: convo,
    }, 201)
    return { ...user, native, viewer, convo, project, mission }
  }
  const alice = await seed("alice")
  const bob = await seed("bob")
  bob.viewer.close()
  await register(alice.native, alice.viewer, "second")
  const { mission: second } = await call(alice.native, "/missions", {
    title: "Check examples", project: alice.project.id, convo_id: "second",
  }, 201)
  const { item: question } = await call(alice.native, "/items", {
    kind: "question", title: "Which edition?", convo_id: alice.convo,
  }, 201)
  const { milestone } = await call(alice.native, "/milestones", {
    kind: "progress", title: "Draft ready", convo_id: alice.convo, mission: alice.mission.id,
  }, 201)
  const priv = createAgent(db, alice.id, "private-box")
  pinDevicePrivate(db, priv.deviceId, true)
  await register(priv.token, alice.viewer, "hidden-conversation")
  alice.viewer.close()
  const { project: hidden } = await call(priv.token, "/projects", {
    title: "Hidden project", convo_id: "hidden-conversation",
  }, 201)
  const { mission: secret } = await call(priv.token, "/missions", {
    title: "Hidden mission", project: alice.project.id, convo_id: "hidden-conversation",
  }, 201)
  setIntegrationsEnabled(db, true)
  const integration = newIntegrationToken()
  insertIntegration(db, {
    userId: alice.id, slug: "ci", displayName: "CI", scopes: ["messages"],
    tokenHash: hashIntegrationToken(integration),
  })

  if (signed) Object.assign(alice, await enableSigning(alice))

  // Count row changes independently of request logs, including updates that leave totals unchanged.
  db.exec("CREATE TEMP TABLE audit (name TEXT)")
  const tables = ["projects", "missions", "items", "item_comments", "milestones",
    "mission_conversations", "project_notes", "agent_spawn_requests"]
  for (const table of tables) {
    for (const op of ["INSERT", "UPDATE", "DELETE"]) {
      db.exec(`CREATE TEMP TRIGGER audit_${table}_${op} AFTER ${op} ON ${table}
        BEGIN INSERT INTO audit VALUES ('${table}'); END`)
    }
  }
  db.exec(`CREATE TEMP TRIGGER audit_role AFTER UPDATE OF coordinator_convo_id ON user_settings
    BEGIN INSERT INTO audit VALUES ('coordinator'); END`)
  function counts() {
    const total = table => db.prepare("SELECT COUNT(*) AS n FROM " + table).get().n
    return Object.fromEntries([...tables, "audit"].map(table => [table, total(table)]))
  }
  async function answer() {
    await call(alice.token, "/items/" + question.id + "/close", { resolution: "answered" })
  }
  // A separate native fixture client replies. Closing an item is a different operation.
  async function reply() {
    const path = "/items/" + question.id
    const { comment } = await call(alice.token, path + "/comments", { body: "Fixture edition" }, 201)
    const thread = await call(alice.token, path)
    assert.equal(thread.item.awaiting, "agent")
    assert.equal(thread.item.state, "open")
    assert.equal(thread.comments.at(-1).id, comment.id)
    assert.equal(comment.author, "user")
  }
  async function edit() {
    await call(alice.native, "/missions/" + alice.mission.id,
      { status: "Native edit", convo_id: alice.convo }, 200, "PATCH")
  }
  async function merge() {
    const { project } = await call(alice.token, "/projects", { title: "Survivor" }, 201)
    await call(alice.token, "/projects/" + alice.project.id + "/merge", { into: project.id })
    return project
  }
  return { base, http, alice, bob, integration, hidden, secret, second, question, milestone,
    call, answer, reply, edit, merge, counts }
}
