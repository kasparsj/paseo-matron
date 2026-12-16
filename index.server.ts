import { watch as watchFiles } from "node:fs"
import { join } from "node:path"
import type { PluginServerContext } from "@getpaseo/plugin/server"
import { execute } from "./server/actions.ts"
import { backend, directory } from "./server/backend.ts"
import { openDatabase } from "./server/database.ts"
import { Journal } from "./server/journal.ts"
import { observeTurn } from "./server/local.ts"
import { notifications } from "./server/notifications.ts"
import { switches } from "./server/switch.ts"
import { toolsFor } from "./server/tools.ts"
import { viewers } from "./server/viewer.ts"
import { dashboardRpc, operatorRpc } from "./shared/dashboard.ts"
import { switchRpc } from "./shared/switch.ts"
import { viewerRpc } from "./shared/viewer.ts"

function runtime(home: string, selected: ReturnType<typeof backend>) {
  const { scope } = selected
  if (selected.mode === "connected") {
    const sessions = viewers(home, scope)
    return { mode: selected.mode, scope, sessions, close: sessions.close }
  }
  const journal = new Journal(openDatabase(home, scope))
  const watch = notifications(journal)
  const dir = directory(home)
  // Stop local subscriptions even if an external CLI changes the selection while idle.
  const changes = watchFiles(scope === "default" ? dir : join(dir, "backend"), () => {
    try {
      if (backend(home).scope === scope) return
    } catch { /* Invalid selections also suspend the watcher. */ }
    void watch.stop()
  })
  changes.on("error", () => { void watch.stop() })
  return {
    mode: selected.mode, scope, journal, watch,
    async close() {
      changes.close()
      await watch.stop()
      journal.db.close()
    },
  }
}

export default function contribute(server: PluginServerContext) {
  if (!process.env.PASEO_HOME) throw Error("Missing PASEO_HOME")
  const home = process.env.PASEO_HOME
  const setup = switches(home)
  let active = runtime(home, backend(home))
  let closed = false
  function current() {
    if (closed) throw Error("Matron plugin closed")
    const selected = backend(home)
    if (selected.scope !== active.scope) {
      const previous = active
      active = runtime(home, selected)
      void previous.close()
    }
    return active
  }

  server.handle(switchRpc, async input => {
    const result = await setup.handle(input)
    if (result.state === "changed") current()
    return result
  })
  server.handle(viewerRpc, input => {
    const state = current()
    return state.mode === "connected" ? state.sessions.handle(input) : { state: "denied" as const }
  })
  server.handle(dashboardRpc, ({ scopeOnly, scope }, { paseo }) => {
    const state = current()
    if (state.mode === "connected")
      return { mode: state.mode, scope: state.scope, state: "denied" as const }
    if (scope && scope !== state.scope) throw Error("Matron backend changed. Refresh the dashboard.")
    if (scopeOnly) return { mode: state.mode, scope: state.scope }
    state.watch.start(paseo)
    return { mode: state.mode, scope: state.scope, ...state.journal.dashboard() }
  })
  server.handle(operatorRpc, async ({ token }, { paseo }) => {
    const state = current()
    if (state.mode !== "standalone") throw Error("Matron backend changed. Local actions unavailable.")
    await execute(state.journal, paseo, token)
    if (current() === state) state.watch.start(paseo)
    return null
  })
  server.addHook("agent.turn.after", async (event, { paseo }) => {
    const state = current()
    if (state.mode === "standalone") await observeTurn(state.journal, paseo, event)
  })
  server.addHook("agent.open.before", async ({ request }, { paseo }) => {
    const state = current()
    if (state.mode !== "standalone") return
    state.watch.start(paseo)
    try {
      const tools = toolsFor(state.journal, request)
      if (!tools.length) return
      const { self } = await paseo.hosts.list()
      if (current() === state && self.serverId === state.journal.owner()?.serverId)
        return { ...request, tools: [...request.tools, ...tools] }
    } catch {
      console.warn("Could not verify the Matron coordinator. Opening without Journal tools.")
    }
  })
  return async () => {
    closed = true
    setup.close()
    await active.close()
  }
}
