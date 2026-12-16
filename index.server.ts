import { watch as watchFiles } from "node:fs"
import { join } from "node:path"
import type { PluginServerContext } from "@getpaseo/plugin/server"
import { viewers } from "./server/viewer.ts"
import { viewerRpc } from "./shared/viewer.ts"
import { execute } from "./server/actions.ts"
import { backend, directory } from "./server/backend.ts"
import { openDatabase } from "./server/database.ts"
import { Journal } from "./server/journal.ts"
import { observeTurn } from "./server/local.ts"
import { notifications } from "./server/notifications.ts"
import { toolsFor } from "./server/tools.ts"
import { dashboardRpc, operatorRpc } from "./shared/dashboard.ts"

export default function contribute(server: PluginServerContext) {
  const home = process.env.PASEO_HOME
  const selected = backend(home)
  const denied = (scope: string) => ({ mode: "connected", scope, state: "denied" } as const)
  if (selected.mode === "connected") {
    server.handle(dashboardRpc, () => {
      const current = backend(home)
      if (current.mode !== "connected") throw Error("Matron backend changed. Reload the plugin.")
      return denied(current.scope)
    })
    const sessions = viewers(home!, selected.scope)
    server.handle(viewerRpc, sessions.handle)
    return sessions.close
  }

  const journal = new Journal(openDatabase(home, selected.scope))
  const watch = notifications(journal)
  const active = () => {
    try {
      return backend(home).scope === selected.scope
    } catch {
      return false
    }
  }
  // Release subscriptions promptly. Transaction checks also cover events already in flight.
  const dir = directory(home)
  const changes = watchFiles(selected.scope === "default" ? dir : join(dir, "backend"), () => {
    if (!active()) void watch.stop()
  })
  changes.on("error", () => { void watch.stop() })

  server.handle(dashboardRpc, ({ scopeOnly, scope }, { paseo }) => {
    const current = backend(home)
    if (current.mode === "connected") return denied(current.scope)
    if (current.scope !== selected.scope || (scope && scope !== current.scope))
      throw Error("Matron backend changed. Reload the plugin.")
    if (scopeOnly) return current
    watch.start(paseo)
    return { ...current, ...journal.dashboard() }
  })
  server.handle(operatorRpc, async ({ token }, { paseo }) => {
    await execute(journal, paseo, token)
    if (active()) watch.start(paseo)
    return null
  })
  server.addHook("agent.turn.after", async (event, { paseo }) => {
    if (active()) await observeTurn(journal, paseo, event)
  })
  server.addHook("agent.open.before", async ({ request }, { paseo }) => {
    if (!active()) return
    watch.start(paseo)
    try {
      const tools = toolsFor(journal, request)
      if (!tools.length) return
      const { self } = await paseo.hosts.list()
      if (self.serverId === journal.owner()?.serverId)
        return { ...request, tools: [...request.tools, ...tools] }
    } catch {
      console.warn("Could not verify the Matron coordinator. Opening without Journal tools.")
    }
  })
  return async () => {
    changes.close()
    await watch.stop()
    journal.db.close()
  }
}
