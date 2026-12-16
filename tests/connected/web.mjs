// Optional Chrome trial. Point PLAYWRIGHT_MODULE at an existing absolute ESM entry.
import assert from "node:assert/strict"
import test from "node:test"
import { execFileSync } from "node:child_process"
import { cpSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { createPaseoApi } from "@getpaseo/client"
import { createHostClient } from "@getpaseo/client/node"
import { backend, directory } from "../../server/backend.ts"
import { openDatabase } from "../../server/database.ts"
import { Journal } from "../../server/journal.ts"
import { address, intake } from "../fixture.mjs"
import { audit } from "./approval.mjs"
import { install } from "./daemon.mjs"
import { journalFixture } from "./fixture.mjs"

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE)
const button = (page, name) => page.getByRole("button", { name, exact: true })
const project = page => page.getByText(/Project #1 · alice release/)
const locked = page => page.getByText("Dashboard locked", { exact: true })
const code = page => page.getByText(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/)
const existing = "Connect existing Journal"
const firstSetup = "Set up one Journal"
const confirmAbsent = "I confirmed there is no existing Journal"
const journalUrl = page => page.getByLabel("Journal URL")

async function noSetup(page) {
  for (const action of [existing, firstSetup, confirmAbsent, "Get host pairing code", "Use remote Journal"])
    assert.equal(await button(page, action).count(), 0, "Unexpected setup action " + action)
  assert.equal(await journalUrl(page).count(), 0)
  assert.equal(await code(page).count(), 0)
}

const context = page => page.getByText(/ · (sample|copied) · Trial (Alpha|Beta|Copy) \(/)
const close = page => page.getByLabel("Close plugin", { exact: true }).click()
async function globalView(page) {
  await project(page).waitFor()
  assert.equal(await context(page).count(), 0)
  assert.equal(await button(page, "Choose another").count(), 0)
  assert.equal(await page.getByText(/Forget workspace mission|Forget project suggestion|Shortcuts expire/).count(), 0)
  assert.equal(await page.getByText(/Which edition|Draft ready|alice guide|Check examples/).count(), 0)
  return page.getByRole("link").filter({ hasText: /Project #/ }).allInnerTexts()
}

for (const [surface, offset] of [["settings", -1000], ["dashboard", 1000]]) {
  test(`Paseo Web from ${surface} with client clock offset ${offset} ms`, async t => {
    await trial(t, surface, offset)
  })
}

async function setup(t, surface, offset, plugin, checkEntry = false) {
  const f = await journalFixture(t, { signed: true })
  const auditTrail = audit(f)
  const { pairs, devices, traffic } = auditTrail
  const before = f.counts()
  const original = await devices()
  const daemon = await install(t, true, plugin)
  const { home, listen, env, clients } = daemon
  if (checkEntry && surface === "dashboard") {
    // Seed only the disposable local database, before measuring any reader actions.
    const journal = new Journal(openDatabase(home))
    try {
      journal.create(journal.bind(address("fixture-coordinator"), 0), { ...intake, title: "Existing Local Release" })
    } finally { journal.db.close() }
  }
  const localProject = page => page.getByText("Existing Local Release", { exact: true })
  const localContent = page => surface === "dashboard" ? localProject(page) :
    page.getByText("No projects recorded yet.", { exact: true })
  const beforeLocal = traffic.length
  const browser = await chromium.launch({ channel: "chrome", env, args: ["--disable-sync", "--disable-background-networking"] })
  clients.push(browser)
  const logs = []
  let writes = 0
  const logouts = new Map()
  const setupDenials = new Map()
  function nextLogout(page) {
    const { promise, resolve } = Promise.withResolvers()
    logouts.set(page, resolve)
    return promise
  }
  async function profile() {
    // browser.newPage creates a fresh browser context with independent storage.
    const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, colorScheme: "dark" })
    page.setDefaultTimeout(12000)
    page.on("console", event => logs.push(event.text()))
    page.on("pageerror", error => logs.push(error.message))
    page.on("websocket", socket => {
      socket.on("framesent", ({ payload }) => {
        if (String(payload).includes('"action":"logout"')) logouts.get(page)?.()
        if (/workspace\.metadata\.update\.request|agent\.create\.request|create_agent_request/.test(String(payload))) writes++
      })
      socket.on("framereceived", ({ payload }) => {
        const frame = String(payload)
        if (frame.includes('"plugin.rpc.invoke.response"') && frame.includes('"reason":"denied"'))
          setupDenials.get(page)?.()
      })
    })
    if (plugin) await page.addInitScript(() => {
      // Chrome offline mode alone may leave an existing socket connected.
      const sockets = new Set()
      let failWorkspace
      window.failNextLookup = id => { failWorkspace = id }
      window.WebSocket = class extends WebSocket {
        send(data) {
          if (failWorkspace && String(data).includes("fetch_workspaces_request") && String(data).includes(failWorkspace)) {
            failWorkspace = undefined
            throw Error("Fixture lookup failure")
          }
          return super.send(data)
        }
        constructor(...args) {
          super(...args)
          sockets.add(this)
          this.addEventListener("close", () => sockets.delete(this))
        }
      }
      window.disconnectFixture = () => { for (const socket of sockets) socket.close() }
    })
    await page.goto("http://" + listen)
    await page.getByText(/Paseo Matron \(paseo-matron\)/).waitFor()
    await Promise.all([button(page, "Allow").click(), button(page, "Skip setup").click()])
    await button(page, "Matron").waitFor()
    // Shift both clients through setup, first access and independent viewer approval.
    await page.clock.install({ time: new Date(Date.now() + offset) })
    return page
  }
  const [a, b] = await Promise.all([profile(), profile()])
  if (surface === "settings") {
    for (const name of ["Settings", "Plugins", "Paseo Matron"]) await button(a, name).click()
  } else {
    await button(a, "Matron").click()
  }
  const sqlite = () => readFileSync(directory(home) + "/journal.sqlite")
  const local = sqlite()
  let mount
  if (checkEntry) {
    await button(a, existing).waitFor()
    await button(a, firstSetup).waitFor()
    await a.getByText(/everyone on this Paseo host/i).first().waitFor()
    await button(a, firstSetup).click()
    assert.equal(await journalUrl(a).count(), 0)
    assert.equal(await button(a, "Get host pairing code").count(), 0)
    await a.getByText(/Ask the service owner whether a Journal already exists/).waitFor()
    await button(a, "Cancel").click()
    await button(a, firstSetup).waitFor()
    assert.equal(await button(a, confirmAbsent).count(), 0)
    await button(a, existing).click()
    await journalUrl(a).fill(f.base)
    await button(a, "Cancel").click()
    await button(a, existing).waitFor()

    await button(b, "Matron").click()
    await localContent(b).first().waitFor()
    mount = await b.getByText(/^Mount /).innerText()
    await button(b, firstSetup).click()
    await button(b, confirmAbsent).waitFor()
    await b.context().setOffline(true)
    await b.evaluate(() => window.disconnectFixture())
    await b.getByText("Reconnect to the selected host to refresh.", { exact: true }).waitFor()
    await noSetup(b)
    await b.context().setOffline(false)
    await button(b, existing).waitFor()
    assert.equal(await button(b, confirmAbsent).count(), 0)

    // Leave an earlier setup form open in the second client as the first client pairs.
    await button(b, firstSetup).click()
    await button(b, confirmAbsent).click()
    await journalUrl(b).fill(f.base)
    await b.getByLabel("Matron account name").fill(f.alice.name)
    await localContent(b).first().waitFor()
    assert.deepEqual(traffic.slice(beforeLocal), [])
    assert.deepEqual(pairs, { starts: 0, approvals: 0, claims: 0 })
    assert.ok(local.equals(sqlite()))
  }
  if (checkEntry && surface === "settings") {
    await button(a, firstSetup).click()
    await button(a, confirmAbsent).click()
    assert.equal(await journalUrl(a).inputValue(), "")
  } else {
    await button(a, existing).click()
  }
  await journalUrl(a).fill(f.base + "/")
  await a.getByLabel("Matron account name").fill(f.alice.name)
  assert.equal(pairs.starts, 0)
  await button(a, "Get host pairing code").click()
  await code(a).waitFor()
  const instructions = await a.locator("body").innerText()
  assert.ok(instructions.includes("Add Agent") && instructions.includes("write access"))
  const hostCode = await code(a).innerText()
  await f.alice.approve(hostCode)
  await button(a, "Use remote Journal").waitFor()
  const [host] = (await devices()).filter(id => !original.includes(id))
  await a.getByText(f.base, { exact: true }).waitFor()
  await a.getByText("alice · Account #" + f.alice.id + " · Device #" + host, { exact: true }).waitFor()
  assert.equal(backend(home).mode, "standalone")
  assert.equal(traffic.includes("GET /projects"), false)
  const delayedPair = checkEntry && surface === "dashboard"
  const denied = delayedPair && new Promise(resolve => setupDenials.set(b, resolve))
  const release = delayedPair ? await hold(b, f, "/pair/start", () => button(b, "Get host pairing code").click()) : undefined
  try {
    await button(a, "Use remote Journal").click()
    await project(a).waitFor()
    assert.equal(backend(home).deviceId, host)
    if (checkEntry) await b.clock.fastForward(15000)
    else await button(b, "Matron").click()
    await locked(b).waitFor()
  } finally { release?.() }
  if (denied) {
    await Promise.race([denied, b.waitForTimeout(5000).then(() => assert.fail("Missing late setup reply"))])
    setupDenials.delete(b)
    assert.equal(backend(home).deviceId, host)
  }
  if (checkEntry) {
    assert.equal(await b.getByText(/^Mount /).innerText(), mount)
    await noSetup(b)
    assert.ok(local.equals(sqlite()))
  }
  assert.equal(await project(b).count(), 0)
  assert.equal(traffic.filter(req => req === "GET /projects").length, 1)
  const hostStarts = delayedPair ? 2 : 1
  assert.deepEqual(pairs, { starts: hostStarts, approvals: 1, claims: 1 })
  assert.equal((await devices()).length, original.length + 1)
  assert.equal((await devices(f.bob)).length, 2)
  assert.deepEqual(f.counts(), before)
  return { ...auditTrail, ...daemon, a, b, f, logs, original, host, hostCode, hostStarts, before,
    local, sqlite, localContent, nextLogout, writes: () => writes }
}

async function trial(t, surface, offset) {
  const fixture = await setup(t, surface, offset, mountedPlugin(t), true)
  const { a, b, f, home, logs, original, host, hostCode, hostStarts, before, devices, pairs, redacted, paseo,
    local, localContent, sqlite, traffic, writes } = fixture
  await project(a).click()
  await a.getByText(/Which edition/).waitFor()
  await f.answer()
  const answered = f.counts()
  assert.equal(answered.audit - before.audit, 3)
  await button(a, "Refresh").click()
  await a.getByText("No pending questions.").waitFor()
  assert.equal(await a.getByText(/Which edition/).count(), 0)
  if (surface === "dashboard") {
    const { env, paseo } = fixture
    const path = env.HOME + "/copied"
    mkdirSync(path)
    await paseo("workspace", "create", "--path", path, "--isolation", "local", "--title", "Trial Copy", "--json")
    await close(a)
    await a.getByText("Trial Copy", { exact: true }).first().click()
    await a.keyboard.press("Control+k")
    await a.getByText("Open Matron for this workspace", { exact: true }).click()
    await a.getByText(/ · copied · Trial Copy /).waitFor()
    await project(a).click()
    await a.getByText("No pending questions.").waitFor()
    await b.goto(a.url())
    await locked(b).waitFor()
  }
  await button(b, "Authorize with Matron").click()
  const viewerCode = await code(b).innerText()
  await f.alice.approve(viewerCode)
  await project(b).waitFor()
  if (surface === "dashboard") {
    const copiedView = await globalView(b)
    await close(b)
    await button(b, "Matron").click()
    assert.deepEqual(await globalView(b), copiedView)
  }
  const added = (await devices()).filter(id => !original.includes(id))
  assert.equal(added.length, 2)
  assert.deepEqual(pairs, { starts: hostStarts + 1, approvals: 2, claims: 2 })
  await b.setViewportSize({ width: 390, height: 844 })
  await project(b).waitFor()
  for (const page of [a, b]) {
    const stored = await page.evaluate(() => JSON.stringify([location.href, localStorage, sessionStorage]))
    redacted(stored)
    assert.ok(!/alice release|Which edition|Draft ready/.test(stored))
    assert.ok(!stored.includes(hostCode) && !stored.includes(viewerCode))
  }
  if (surface === "settings") {
    await a.reload()
    await locked(a).waitFor()
    await f.alice.revoke(host)
    await button(b, "Refresh").click()
    await locked(b).waitFor()
  } else {
    await f.alice.revoke(added.find(id => id !== host))
    await button(b, "Refresh").click()
    await locked(b).waitFor()
    await button(a, "Refresh").click()
    await a.getByText("No pending questions.").waitFor()
    // Move wall time without expiring unrelated Paseo transport timers mid-request.
    await a.clock.setSystemTime(new Date(Date.now() + 901_000))
    await close(a)
    await button(a, "Matron").click()
    await project(a).waitFor()
    await button(a, "Sign out").click()
    await locked(a).waitFor()
    await close(a)
    await button(a, "Matron").click()
    await locked(a).waitFor()
    // Return to the test's normal offset before requesting a fresh switch ticket.
    await a.clock.setSystemTime(new Date(Date.now() + offset))
  }
  for (const page of [a, b]) {
    assert.equal(await project(page).count(), 0)
    await noSetup(page)
  }
  const selected = backend(home)
  assert.equal(selected.mode, "connected")
  assert.equal(selected.endpoint, f.base)
  assert.equal(selected.deviceId, host)
  await button(a, "Switch to local Journal").click()
  await button(a, "Use local Journal").click()
  await localContent(a).first().waitFor()
  const localBoundary = traffic.length
  await button(a, "Refresh").click()
  await button(a, "Refresh").waitFor()
  await localContent(a).first().waitFor()
  assert.deepEqual(traffic.slice(localBoundary), [])
  assert.equal(backend(home).mode, "standalone")
  assert.ok(local.equals(sqlite()))
  assert.equal(writes(), 0)
  assert.deepEqual(pairs, { starts: hostStarts + 1, approvals: 2, claims: 2 })
  for (const device of await devices()) if (!original.includes(device)) await f.alice.revoke(device)
  assert.deepEqual(await devices(), original)
  assert.deepEqual(f.counts(), answered)
  logs.push(await paseo("plugin", "logs", "paseo-matron", "--json"))
  redacted(logs)
  assert.ok(!logs.some(text => text.includes(hostCode) || text.includes(viewerCode) || /alice release|Which edition/.test(text)))
}

const rememberProject = "Remember project for this session"
const rememberMission = "Remember mission for this workspace"
const missionRow = (page, mission) => page.getByText("#" + mission.num + " · " + mission.title, { exact: true })
async function remember(page, label, action = "Save") {
  await button(page, label).click()
  await button(page, action).click()
  await button(page, action).waitFor({ state: "hidden" })
  await button(page, "Refresh").waitFor()
}

async function openMission(page, mission, traffic) {
  await button(page, "Choose another").waitFor()
  assert.equal(await button(page, "Back to project").count(), 0)
  const start = traffic.length
  await button(page, "Open").click()
  await button(page, "Back to project").waitFor()
  await missionRow(page, mission).waitFor()
  assert.deepEqual(traffic.slice(start).filter(path => /^GET \/(projects|missions)/.test(path)), [
    "GET /projects", "GET /projects/" + mission.project_id, "GET /missions/" + mission.id,
  ])
}

async function hold(page, f, path, start) {
  const held = Promise.withResolvers()
  function intercept(req, res) {
    if (req.url !== path) return
    f.http.off("request", intercept)
    const end = res.end.bind(res)
    res.end = (...args) => { held.resolve(() => end(...args)); return res }
  }
  f.http.prependListener("request", intercept)
  await start()
  return Promise.race([held.promise, page.waitForTimeout(5000).then(() => assert.fail("Missing held read"))])
}

test("workspace shortcuts return to distinct missions at one path and stay private to one viewer", async t => {
  const { a, b, f, logs, original, host, hostCode, before, devices, pairs, reads, redacted, paseo, env,
    clients, listen, info, file, traffic, local, sqlite, nextLogout, writes } = await setup(t, "dashboard", 0)
  const client = createHostClient(listen, {
    clientId: crypto.randomUUID(), clientType: "cli", reconnect: { enabled: false },
    localCredential: () => file("local-credential"),
  })
  clients.push(client)
  await client.connect()
  assert.equal(client.getLastServerInfoMessage().serverId, info.serverId)
  assert.equal((await client.fetchAgents()).entries.length, 0)
  const api = createPaseoApi(client)
  const path = env.HOME + "/sample"
  mkdirSync(path)
  async function create(title) {
    const { workspaceId } = JSON.parse(await paseo("workspace", "create", "--path", path,
      "--isolation", "local", "--title", title, "--json"))
    return api.workspaces.ref(workspaceId)
  }
  const alpha = await create("Trial Alpha")
  const beta = await create("Trial Beta")
  const snapshots = await Promise.all([alpha.refresh(), beta.refresh()])
  assert.notEqual(alpha.id, beta.id)
  assert.equal(alpha.projectId, beta.projectId)
  assert.equal(alpha.directory, beta.directory)
  async function command(page, workspace) {
    await page.getByText(workspace.current().title, { exact: true }).first().click()
    await page.waitForURL(url => url.pathname.endsWith("/workspace/" + workspace.id))
    await page.keyboard.press("Control+k")
    await page.getByText("Open Matron for this workspace", { exact: true }).click()
    await page.waitForURL(url => url.searchParams.has("param.lookup"))
    const url = new URL(page.url())
    assert.deepEqual([...url.searchParams.keys()], ["param.lookup"])
    assert.match(url.searchParams.get("param.lookup"), /^[0-9a-f-]{36}$/)
    return url.href
  }
  async function signed(page, workspace, offer = false) {
    const url = await command(page, workspace)
    if (offer) await button(page, "Choose another").waitFor()
    else await project(page).waitFor()
    await context(page).waitFor()
    assert.ok((await context(page).innerText()).endsWith(workspace.current().title + " (" + workspace.id.slice(-8) + ")"))
    assert.equal(await page.getByText(/Which edition|Draft ready/).count(), 0)
    if (!offer) assert.equal(await button(page, "Choose another").count(), 0)
    return url
  }
  const baseline = await globalView(a)
  assert.equal(baseline.length, 1)
  await close(a)
  const copied = await signed(a, alpha)
  await project(a).click()
  await a.getByText(/Which edition/).waitFor()
  await close(a)
  await a.waitForURL(url => url.pathname.endsWith("/workspace/" + alpha.id))
  assert.deepEqual(pairs, { starts: 1, approvals: 1, claims: 1 })
  assert.ok(reads.length >= 3 && reads.every(device => device === host))

  // Two manual selections per visit remain possible without saving.
  const targets = [[beta, f.second], [alpha, f.alice.mission]]
  for (const [workspace, mission] of targets) {
    assert.notEqual(await signed(a, workspace), copied)
    await project(a).click()
    await missionRow(a, mission).click()
    await button(a, "Back to project").waitFor()
    await remember(a, rememberMission)
    await close(a)
  }
  assert.deepEqual(f.counts(), before)
  let answered
  for (const [workspace, mission] of targets) {
    const url = await signed(a, workspace, true)
    if (workspace === alpha) {
      await b.goto(url)
      await locked(b).waitFor()
      assert.equal(await context(b).count(), 0)
    }
    await openMission(a, mission, traffic)
    logs.push(await a.evaluate(() => JSON.stringify([location.href, history.state, localStorage, sessionStorage])))
    if (workspace === alpha) {
      await a.getByText(/Which edition/).waitFor()
      await a.getByText(/Draft ready/).waitFor()
      assert.deepEqual(f.counts(), before)
      await f.reply()
      answered = f.counts()
      assert.equal(answered.agent_spawn_requests, before.agent_spawn_requests)
      await button(a, "Refresh").click()
      await a.getByText("No pending questions.").waitFor()
      assert.equal(await a.getByText(/Which edition|Fixture edition/).count(), 0)
      await b.goto(a.url())
      await locked(b).waitFor()
    }
    await close(a)
  }
  assert.deepEqual(pairs, { starts: 1, approvals: 1, claims: 1 })
  assert.ok(reads.every(device => device === host))
  await button(b, "Authorize with Matron").click()
  const viewerCode = await code(b).innerText()
  await f.alice.approve(viewerCode)
  const own = await globalView(b)
  await close(b)
  await button(b, "Matron").click()
  assert.deepEqual(await globalView(b), own)
  await close(b)
  for (const [workspace] of targets) {
    await signed(b, workspace)
    await close(b)
  }
  await signed(b, beta)
  await project(b).click()
  await remember(b, rememberProject)
  const viewer = (await devices()).find(device => device !== host && !original.includes(device))
  const unhold = await hold(b, f, "/projects/" + f.alice.project.id, () => button(b, "Refresh").click())
  try { await f.alice.revoke(viewer) } finally { unhold() }
  await locked(b).waitFor()
  assert.equal(await button(b, "Forget project suggestion").count(), 0)
  assert.equal(await context(b).count(), 0)
  await button(a, "Matron").click()
  assert.deepEqual(await globalView(a), baseline)
  await close(a)
  await signed(a, alpha, true)
  assert.deepEqual((await beta.refresh()).metadata, snapshots[1].metadata)
  await alpha.archive()
  await context(a).waitFor({ state: "hidden" })
  assert.equal(await alpha.refresh(), null)
  await beta.archive()
  // Fixture-only restore. The plugin cannot use a path to resolve a workspace.
  assert.equal((await api.workspaces.open(path)).id, alpha.id)
  assert.ok(await alpha.refresh())
  assert.deepEqual(await globalView(a), baseline)
  await close(a)
  await signed(a, alpha)
  // Sign out while the real Journal still holds the project response.
  const release = await hold(a, f, "/projects/" + f.alice.project.id, () => project(a).click())
  try {
    // Replace the command entry while the previous read is still pending.
    await close(a)
    await command(a, alpha)
    await a.getByText("Verifying access to projects…", { exact: true }).waitFor()
    assert.equal(await context(a).count(), 0)
    const logout = nextLogout(a)
    await button(a, "Sign out").click()
    await locked(a).waitFor()
    await Promise.race([logout, a.waitForTimeout(3000).then(() => assert.fail("Logout waited for the project read"))])
  } finally { release() }
  assert.equal(await a.getByText(/Which edition/).count(), 0)
  assert.equal(await context(a).count(), 0)
  await close(a)
  await command(a, alpha)
  await locked(a).waitFor()
  assert.equal(await context(a).count(), 0)
  await button(a, "Switch to local Journal").click()
  await button(a, "Use local Journal").press("Enter")
  await a.getByText("Project dashboard", { exact: true }).waitFor()
  const boundary = traffic.length
  await close(a)
  await command(a, alpha)
  await a.getByText("Project dashboard", { exact: true }).waitFor()
  assert.equal(await context(a).count(), 0)
  assert.deepEqual(traffic.slice(boundary), [])
  assert.ok(local.equals(sqlite()))
  assert.deepEqual(pairs, { starts: 2, approvals: 2, claims: 2 })
  assert.deepEqual(f.counts(), answered)
  assert.equal((await f.call(f.alice.token, "/coordinator")).convo_id, f.alice.convo)
  assert.equal(writes(), 0)
  assert.equal((await client.fetchAgents()).entries.length, 0)
  assert.deepEqual((await alpha.refresh()).metadata, snapshots[0].metadata)
  logs.push(await paseo("plugin", "logs", "paseo-matron", "--json"))
  for (const page of [a, b]) {
    logs.push(await page.evaluate(() => JSON.stringify([location.href, history.state, localStorage, sessionStorage])))
  }
  redacted(logs)
  for (const id of [f.alice.project.id, f.alice.mission.id, f.second.id]) assert.ok(!logs.some(text => text.includes(id)))
  assert.ok(!logs.some(text => text.includes(hostCode) || text.includes(viewerCode) ||
    /alice release|alice guide|Check examples|Which edition|Draft ready|Trial Alpha|Trial Beta/.test(text)))
  for (const device of await devices()) if (!original.includes(device)) await f.alice.revoke(device)
  assert.deepEqual(await devices(), original)
})

// Register a temporary entry point that shows when the screen remounts.
function mountedPlugin(t) {
  const root = mkdtempSync(tmpdir() + "/mounted-")
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const file of ["package.json", "paseo-plugin.json", "index.client.tsx", "index.server.ts", "client", "server", "shared"])
    cpSync(file, root + "/" + file, { recursive: true })
  symlinkSync(process.cwd() + "/node_modules", root + "/node_modules")
  cpSync("tests/connected/mounted.tsx", root + "/client/mounted.tsx")
  const entry = readFileSync("index.client.tsx", "utf8").replace("export default function contribute", "function contribute")
  writeFileSync(root + "/index.client.tsx", entry + `
    import { mounted } from "./client/mounted.tsx"
    export default client => contribute(mounted(client))
  `)
  return root
}

test("mounted dashboard keeps connected selection when access or settings cannot be verified", async t => {
  const { a, f, home, host, pairs, before, local, sqlite, writes } = await setup(t, "dashboard", 0, mountedPlugin(t))
  const path = directory(home) + "/backend/current.json"
  const selected = readFileSync(path)
  const mount = await a.getByText(/^Mount /).innerText()
  // Fail the next projects response without touching the stored origin or credential.
  const intercept = (req, res) => {
    if (req.url !== "/projects") return
    f.http.off("request", intercept)
    const end = res.end.bind(res)
    res.end = () => {
      res.statusCode = 503
      return end('{"error":"fixture unavailable"}')
    }
  }
  f.http.prependListener("request", intercept)
  try {
    await button(a, "Refresh").click()
    await locked(a).waitFor()
  } finally { f.http.off("request", intercept) }
  await a.getByText("Matron could not verify access. Authorize again to continue.", { exact: true }).waitFor()
  await button(a, "Authorize with Matron").waitFor()
  assert.equal(await project(a).count(), 0)
  await noSetup(a)

  // Temporarily hide only the disposable config file to test unreadable selection.
  renameSync(path, path + ".fixture")
  try {
    await a.clock.fastForward(15000)
    await a.getByText("Journal unavailable", { exact: true }).waitFor()
    await noSetup(a)
    assert.equal(await button(a, "Switch to local Journal").count(), 0)
    assert.equal(await button(a, "Authorize with Matron").count(), 0)
  } finally { renameSync(path + ".fixture", path) }
  await button(a, "Refresh").click()
  await locked(a).waitFor()
  assert.equal(await a.getByText(/^Mount /).innerText(), mount)
  assert.ok(selected.equals(readFileSync(path)), "Connected selection changed")
  assert.deepEqual(pairs, { starts: 1, approvals: 1, claims: 1 })
  assert.deepEqual(f.counts(), before)
  assert.equal(writes(), 0)
  assert.ok(local.equals(sqlite()))
  await f.alice.revoke(host)
})

test("mounted commands recheck worktrees, project suggestions, moves and merges", async t => {
  const { a, b, env, f, paseo, pairs, traffic, writes, original, devices } = await setup(t, "dashboard", 0, mountedPlugin(t))
  const { alice, second } = f
  const { project: other } = await f.call(alice.token, "/projects", { title: "Other release" }, 201)
  const before = f.counts()
  async function repository(parent, title) {
    const path = env.HOME + "/" + parent + "/sample"
    mkdirSync(path, { recursive: true })
    const git = (...args) => execFileSync("git", args, { cwd: path, env })
    git("init", "--quiet", "-b", "main")
    git("-c", "user.email=fixture@example.invalid", "-c", "user.name=fixture", "commit", "--quiet", "--allow-empty", "-m", "initial")
    return JSON.parse(await paseo("workspace", "create", "--path", path, "--isolation", "local", "--title", title, "--json"))
  }
  const repo = await repository("one", "Original")
  const copy = await repository("two", "Copy")
  const projects = JSON.parse(await paseo("project", "ls", "--json"))
  const projectId = projects.find(p => p.path === env.HOME + "/one/sample").projectId
  async function worktree(title) {
    return JSON.parse(await paseo("workspace", "create", "--isolation", "worktree", "--project", projectId,
      "--base", "main", "--new-branch", title, "--title", title, "--json"))
  }
  const alpha = await worktree("Alpha")
  const beta = await worktree("Beta")
  assert.equal(new Set([repo, copy, alpha, beta].map(item => item.workspaceId)).size, 4)
  async function enter(page) {
    await close(page)
    await page.getByText("Alpha", { exact: true }).first().click()
    await page.waitForURL(url => url.pathname.endsWith("/workspace/" + alpha.workspaceId))
    await page.keyboard.press("Control+k")
    await page.getByText("Open Matron for this workspace", { exact: true }).click()
  }
  await enter(b)
  await b.getByText(/Run Open Matron/).waitFor()
  await button(b, "Authorize with Matron").click()
  const viewerCode = await code(b).innerText()
  await b.clock.setSystemTime(new Date(Date.now() + 61_000))
  await f.alice.approve(viewerCode)
  await globalView(b)
  await button(b, "Invoke Alpha").click()
  await button(b, "Refresh").waitFor()
  await b.getByText(/ · Alpha \(/).waitFor()
  await project(b).click()
  await remember(b, rememberProject)
  const reconnect = await hold(b, f, "/projects/" + alice.project.id, () => button(b, "Refresh").click())
  try {
    await b.context().setOffline(true)
    await b.evaluate(() => window.disconnectFixture())
    await project(b).waitFor({ state: "hidden" })
    assert.equal(await button(b, "Forget project suggestion").count(), 0)
  } finally { reconnect() }
  await b.context().setOffline(false)
  await locked(b).waitFor()
  await enter(a)
  await project(a).waitFor()
  const mount = await a.getByText(/^Mount /).innerText()
  const invoke = title => button(a, "Invoke " + title).click()
  const label = workspace => a.getByText(new RegExp(" · .* \\(" + workspace.workspaceId.slice(-8) + "\\)$"))
  await label(alpha).waitFor()
  await project(a).click()
  await remember(a, rememberProject)
  await missionRow(a, alice.mission).click()
  await remember(a, rememberMission)
  await invoke("Beta")
  await label(beta).waitFor()
  await a.getByText("Suggested project", { exact: true }).waitFor()
  await button(a, "Open").click()
  await missionRow(a, second).click()
  await remember(a, rememberMission)
  await invoke("Copy")
  await label(copy).waitFor()
  assert.equal(await button(a, "Choose another").count(), 0)
  await project(a).click()
  await remember(a, rememberProject)
  await invoke("Original")
  await label(repo).waitFor()
  await button(a, "Choose another").click()
  await a.getByText(/ · Other release$/).click()
  await remember(a, rememberProject, "Cancel")
  await invoke("Original")
  await a.getByText(/ · alice release · open/).waitFor()
  await button(a, "Choose another").click()
  await a.getByText(/ · Other release$/).click()
  await remember(a, rememberProject, "Replace")
  await invoke("Copy")
  await label(copy).waitFor()
  await a.getByText(/ · alice release · open/).waitFor()
  await invoke("Original")
  await label(repo).waitFor()
  await a.getByText(/ · Other release · open/).waitFor()
  await button(a, "Forget project suggestion").click()
  await project(a).waitFor()
  await invoke("Alpha")
  await openMission(a, alice.mission, traffic)
  await paseo("workspace", "rename", alpha.workspaceId, "Renamed", "--json")
  await a.getByText(/ · Renamed \(/).waitFor()
  for (const [title, workspace, mission] of [["Beta", beta, second], ["Beta", beta, second], ["Renamed", alpha, alice.mission]]) {
    const release = await hold(a, f, "/projects/" + alice.project.id, () => button(a, "Refresh").click())
    try {
      await invoke(title)
      await button(a, "Back to project").waitFor({ state: "hidden" })
      assert.equal(await a.getByText(/Which edition|Draft ready/).count(), 0)
    } finally { release() }
    await label(workspace).waitFor()
    assert.equal(await a.getByText(/^Mount /).innerText(), mount)
    await openMission(a, mission, traffic)
  }
  await button(a, "Replay").click()
  await globalView(a)
  assert.deepEqual(f.counts(), before)
  await f.call(alice.token, "/missions/" + second.id + "/close", { summary: "Done" })
  const closed = f.counts()
  await invoke("Beta")
  await a.getByText(/Check examples · closed/).waitFor()
  await openMission(a, second, traffic)
  await a.getByText(/^closed ·/).waitFor()
  await invoke("Beta")
  await button(a, "Choose another").click()
  await project(a).click()
  await missionRow(a, alice.mission).click()
  // Fail the final workspace check after a valid signed mission read.
  await button(a, rememberMission).click()
  for (const action of ["Replace", "Open"]) {
    const mission = action === "Replace" ? alice.mission : second
    await button(a, action).waitFor()
    const release = await hold(a, f, "/missions/" + mission.id, () => button(a, action).click())
    try { await a.evaluate(id => window.failNextLookup(id), beta.workspaceId) }
    finally { release() }
    await a.getByText(/Paseo could not verify this workspace/).waitFor()
    await globalView(a)
    await invoke("Beta")
    await a.getByText(/Check examples · closed/).waitFor()
  }
  await button(a, "Choose another").click()
  await project(a).click()
  await missionRow(a, alice.mission).click()
  await remember(a, rememberMission, "Replace")
  await invoke("Beta")
  await openMission(a, alice.mission, traffic)
  await button(a, "Forget workspace mission").click()
  await invoke("Beta")
  await project(a).waitFor()
  assert.equal(await button(a, "Choose another").count(), 0)
  await invoke("Renamed")
  await button(a, "Choose another").waitFor()
  assert.deepEqual(f.counts(), closed)
  // Move after the project snapshot, before the exact mission read.
  const resume = await hold(a, f, "/projects/" + alice.project.id, () => button(a, "Open").click())
  try { await f.call(alice.token, "/missions/" + alice.mission.id, { project: other.id }, 200, "PATCH") }
  finally { resume() }
  const moved = f.counts()
  await a.getByText(/That destination changed/).waitFor()
  assert.equal(await button(a, "Back to project").count(), 0)
  assert.equal(await button(a, "Forget workspace mission").count(), 0)
  await invoke("Copy")
  await button(a, "Choose another").waitFor()
  assert.deepEqual(f.counts(), moved)
  const release = await hold(a, f, "/projects", () => button(a, "Open").click())
  try { await f.merge() } finally { release() }
  const merged = f.counts()
  await a.getByText(/That destination changed/).waitFor()
  await a.getByRole("link", { name: /Survivor/ }).waitFor()
  assert.equal(await button(a, "Forget project suggestion").count(), 0)
  assert.equal(await button(a, "Back to projects").count(), 0)
  await a.getByText(/ · Other release$/).click()
  await remember(a, rememberProject)
  const finish = await hold(a, f, "/projects/" + other.id, () => button(a, "Refresh").click())
  try {
    await button(a, "Switch to local Journal").click()
    await button(a, "Use local Journal").press("Enter")
    await a.getByText("Project dashboard", { exact: true }).waitFor()
  } finally { finish() }
  await button(a, "Refresh").click()
  await button(a, "Refresh").waitFor()
  assert.equal(await a.getByText(/Other release|Forget project suggestion/).count(), 0)
  assert.deepEqual(pairs, { starts: 2, approvals: 2, claims: 2 })
  assert.equal(writes(), 0)
  assert.deepEqual(f.counts(), merged)
  for (const device of await devices()) if (!original.includes(device)) await alice.revoke(device)
})
