// Optional Chrome trial. Point PLAYWRIGHT_MODULE at an existing absolute ESM entry.
import assert from "node:assert/strict"
import test from "node:test"
import { mkdirSync, readFileSync } from "node:fs"
import { createPaseoApi } from "@getpaseo/client"
import { createHostClient } from "@getpaseo/client/node"
import { backend, directory } from "../../server/backend.ts"
import { audit } from "./approval.mjs"
import { install } from "./daemon.mjs"
import { journalFixture } from "./fixture.mjs"

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE)
const button = (page, name) => page.getByRole("button", { name, exact: true })
const project = page => page.getByText(/Project #1 · alice release/)
const locked = page => page.getByText("Dashboard locked", { exact: true })
const code = page => page.getByText(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/)

const context = page => page.getByText(/ · (sample|copied) · Trial (Alpha|Beta|Copy) \(/)
const close = page => page.getByLabel("Close plugin", { exact: true }).click()
async function globalView(page) {
  await project(page).waitFor()
  assert.equal(await context(page).count(), 0)
  assert.equal(await page.getByText(/Which edition|Draft ready|alice guide|Check examples/).count(), 0)
  return page.getByRole("link").filter({ hasText: /Project #/ }).allInnerTexts()
}

for (const [surface, offset] of [["settings", -1000], ["dashboard", 1000]]) {
  test(`Paseo Web from ${surface} with client clock offset ${offset} ms`, async t => {
    await trial(t, surface, offset)
  })
}

async function setup(t, surface, offset) {
  const f = await journalFixture(t, { signed: true })
  const auditTrail = audit(f)
  const { pairs, devices, traffic } = auditTrail
  const before = f.counts()
  const original = await devices()
  const daemon = await install(t, true)
  const { home, listen, env, clients } = daemon
  const browser = await chromium.launch({ channel: "chrome", env, args: ["--disable-sync", "--disable-background-networking"] })
  clients.push(browser)
  const logs = []
  let writes = 0
  const logout = Promise.withResolvers()
  async function profile() {
    // browser.newPage creates a fresh browser context with independent storage.
    const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, colorScheme: "dark" })
    page.setDefaultTimeout(12000)
    page.on("console", event => logs.push(event.text()))
    page.on("pageerror", error => logs.push(error.message))
    page.on("websocket", socket => socket.on("framesent", ({ payload }) => {
      if (String(payload).includes('"action":"logout"')) logout.resolve()
      if (/workspace\.metadata\.update\.request|agent\.create\.request|create_agent_request/.test(String(payload))) writes++
    }))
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
  await button(a, "Connect remote Journal").click()
  await a.getByLabel("Journal URL").fill(f.base + "/")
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
  await button(a, "Use remote Journal").click()
  await project(a).waitFor()
  assert.equal(backend(home).deviceId, host)
  await button(b, "Matron").click()
  await locked(b).waitFor()
  assert.equal(await project(b).count(), 0)
  assert.equal(traffic.filter(req => req === "GET /projects").length, 1)
  assert.deepEqual(pairs, { starts: 1, approvals: 1, claims: 1 })
  assert.equal((await devices()).length, original.length + 1)
  assert.equal((await devices(f.bob)).length, 2)
  assert.deepEqual(f.counts(), before)
  return { ...auditTrail, ...daemon, a, b, f, logs, original, host, hostCode, before, local, sqlite, logout: logout.promise, writes: () => writes }
}

async function trial(t, surface, offset) {
  const fixture = await setup(t, surface, offset)
  const { a, b, f, logs, original, host, hostCode, before, devices, pairs, redacted, paseo } = fixture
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
  assert.deepEqual(pairs, { starts: 2, approvals: 2, claims: 2 })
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
    await a.getByLabel("Close plugin", { exact: true }).click()
    await button(a, "Matron").click()
    await project(a).waitFor()
    await button(a, "Sign out").click()
    await locked(a).waitFor()
    await a.getByLabel("Close plugin", { exact: true }).click()
    await button(a, "Matron").click()
    await locked(a).waitFor()
  }
  for (const page of [a, b]) assert.equal(await project(page).count(), 0)
  assert.deepEqual(pairs, { starts: 2, approvals: 2, claims: 2 })
  for (const device of await devices()) if (!original.includes(device)) await f.alice.revoke(device)
  assert.deepEqual(await devices(), original)
  assert.deepEqual(f.counts(), answered)
  logs.push(await paseo("plugin", "logs", "paseo-matron", "--json"))
  redacted(logs)
  assert.ok(!logs.some(text => text.includes(hostCode) || text.includes(viewerCode) || /alice release|Which edition/.test(text)))
}

test("workspace command keeps one signed dashboard and forgets context on every exit", async t => {
  const { a, b, f, logs, original, host, hostCode, before, devices, pairs, reads, redacted, paseo, env,
    clients, listen, info, file, traffic, local, sqlite, logout, writes } = await setup(t, "dashboard", 0)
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
  async function signed(page, workspace) {
    const url = await command(page, workspace)
    await project(page).waitFor()
    await context(page).waitFor()
    assert.ok((await context(page).innerText()).endsWith(workspace.current().title + " (" + workspace.id.slice(-8) + ")"))
    assert.equal(await page.getByText(/Which edition|Draft ready|alice guide|Check examples/).count(), 0)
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

  await b.goto(copied)
  await locked(b).waitFor()
  assert.equal(await context(b).count(), 0)
  await close(b)
  await command(b, beta)
  await locked(b).waitFor()
  await b.getByText(/Run Open Matron/).waitFor()
  await button(b, "Authorize with Matron").click()
  const viewerCode = await code(b).innerText()
  await b.clock.setSystemTime(new Date(Date.now() + 61_000))
  await f.alice.approve(viewerCode)
  const own = await globalView(b)
  await close(b)
  await button(b, "Matron").click()
  assert.deepEqual(await globalView(b), own)
  await close(b)
  await signed(b, beta)
  await close(b)

  for (const [workspace, mission] of [[beta, "Check examples"], [alpha, "alice guide"]]) {
    assert.notEqual(await signed(a, workspace), copied)
    await project(a).click()
    await a.getByText(new RegExp(" · " + mission + "$")).click()
    await a.getByText("Back to project", { exact: true }).waitFor()
    await close(a)
  }
  await button(a, "Matron").click()
  assert.deepEqual(await globalView(a), baseline)
  await close(a)
  await signed(a, alpha)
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
  const held = Promise.withResolvers()
  function intercept(req, res) {
    if (req.url !== "/projects/" + f.alice.project.id) return
    f.http.off("request", intercept)
    const end = res.end.bind(res)
    res.end = (...args) => { held.resolve(() => end(...args)); return res }
  }
  f.http.prependListener("request", intercept)
  await project(a).click()
  const release = await Promise.race([held.promise, a.waitForTimeout(5000).then(() => assert.fail("Missing project read"))])
  try {
    // Replace the command entry while the previous read is still pending.
    await close(a)
    await command(a, alpha)
    await a.getByText("Verifying access to projects…", { exact: true }).waitFor()
    assert.equal(await context(a).count(), 0)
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
  assert.deepEqual(f.counts(), before)
  assert.equal(writes(), 0)
  assert.equal((await client.fetchAgents()).entries.length, 0)
  assert.deepEqual((await alpha.refresh()).metadata, snapshots[0].metadata)
  logs.push(await paseo("plugin", "logs", "paseo-matron", "--json"))
  for (const page of [a, b]) {
    logs.push(await page.evaluate(() => JSON.stringify([location.href, history.state, localStorage, sessionStorage])))
  }
  redacted(logs)
  assert.ok(!logs.some(text => text.includes(hostCode) || text.includes(viewerCode) ||
    /alice release|Which edition|Draft ready|Trial Alpha|Trial Beta/.test(text)))
  for (const device of await devices()) if (!original.includes(device)) await f.alice.revoke(device)
  assert.deepEqual(await devices(), original)
})
