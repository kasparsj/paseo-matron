import { execute } from "./server/actions.ts"
import { notifications } from "./server/notifications.ts"
import { observeTurn } from "./server/local.ts"
import { toolsFor } from "./server/tools.ts"
import type { PluginServerContext } from "@getpaseo/plugin/server"
import { openDatabase } from "./server/database.ts"
import { Journal } from "./server/journal.ts"
import { dashboardRpc, operatorRpc } from "./shared/dashboard.ts"

export default function contribute(server: PluginServerContext) {
  const journal = new Journal(openDatabase())
  const watch = notifications(journal)
  server.handle(dashboardRpc, (_, { paseo }) => {
    watch.start(paseo)
    return journal.dashboard()
  })
  server.handle(operatorRpc, async ({ token }, { paseo }) => {
    await execute(journal, paseo, token)
    watch.start(paseo)
    return null
  })
  server.addHook("agent.turn.after", async (event, { paseo }) => observeTurn(journal, paseo, event))
  server.addHook("agent.open.before", async ({ request }, { paseo }) => {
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
    await watch.stop()
    journal.db.close()
  }
}
