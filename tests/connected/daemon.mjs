// Explicit Ubuntu smoke test. Never target a daemon selected by the caller.
import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { createServer } from "node:net"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { setTimeout as delay } from "node:timers/promises"
import { promisify } from "node:util"

const exec = promisify(execFile)
const id = "paseo-matron"

export async function install(t, web = false, plugin = process.cwd()) {
  const root = mkdtempSync("/tmp/matron-installed-")
  const home = join(root, "daemon")
  let listen = join(root, "paseo.sock")
  if (web) {
    const port = createServer()
    await new Promise((resolve, reject) => port.once("error", reject).listen(0, "127.0.0.1", resolve))
    listen = "127.0.0.1:" + port.address().port
    await new Promise(resolve => port.close(resolve))
  }
  const env = {
    PATH: process.env.PATH, HOME: root, TMPDIR: root, PASEO_HOME: home,
    CODEX_HOME: join(root, "codex"), npm_config_offline: "true",
  }
  mkdirSync(home, { mode: 0o700 })
  writeFileSync(join(home, "config.json"), JSON.stringify({
    pluginsEnabled: true, daemon: { listen, relay: { enabled: false } },
    features: { webUi: { enabled: web }, dictation: { enabled: false }, voiceMode: { enabled: false } },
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
    await paseo("plugin", action, action === "install" ? plugin : id)
    const [row] = JSON.parse(await paseo("plugin", "ls", id, "--json"))
    assert.equal(row.path, plugin)
    assert.equal(row.status, "running")
  }
  await load("install")
  return { home, listen, env, file, paseo, clients, info, load }
}
