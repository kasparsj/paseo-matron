// Optional Chrome trial. Point PLAYWRIGHT_MODULE at an existing absolute ESM entry.
import assert from "node:assert/strict"
import test from "node:test"
import { backend } from "../../server/backend.ts"
import { audit } from "./approval.mjs"
import { install } from "./daemon.mjs"
import { journalFixture } from "./fixture.mjs"

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE)
const button = (page, name) => page.getByRole("button", { name, exact: true })
const project = page => page.getByText(/Project #1 · alice release/)
const locked = page => page.getByText("Dashboard locked", { exact: true })
const code = page => page.getByText(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/)

for (const [surface, offset] of [["settings", -1000], ["dashboard", 1000]]) {
  test(`Paseo Web from ${surface} with client clock offset ${offset} ms`, async t => {
    await trial(t, surface, offset)
  })
}

async function trial(t, surface, offset) {
  const f = await journalFixture(t, { signed: true })
  const { pairs, devices, traffic, redacted } = audit(f)
  const before = f.counts()
  const original = await devices()
  const { home, listen, env, clients, paseo } = await install(t, true)
  const browser = await chromium.launch({ channel: "chrome", env, args: ["--disable-sync", "--disable-background-networking"] })
  clients.push(browser)
  const logs = []
  async function profile() {
    // browser.newPage creates a fresh browser context with independent storage.
    const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, colorScheme: "dark" })
    page.setDefaultTimeout(12000)
    page.on("console", event => logs.push(event.text()))
    page.on("pageerror", error => logs.push(error.message))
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
  await project(a).click()
  await a.getByText(/Which edition/).waitFor()
  await f.answer()
  const answered = f.counts()
  assert.equal(answered.audit - before.audit, 3)
  await button(a, "Refresh").click()
  await a.getByText("No pending questions.").waitFor()
  assert.equal(await a.getByText(/Which edition/).count(), 0)
  await button(b, "Authorize with Matron").click()
  const viewerCode = await code(b).innerText()
  await f.alice.approve(viewerCode)
  await project(b).waitFor()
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
