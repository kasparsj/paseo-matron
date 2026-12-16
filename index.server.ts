import { observeTurn } from "./server/local.ts"
import { toolsFor } from "./server/tools.ts"
import type { PluginServerContext } from "@getpaseo/plugin/server"
import { openDatabase } from "./server/database.ts"
import { Journal } from "./server/journal.ts"
import { dashboardRpc } from "./shared/dashboard.ts"

export default function contribute(server: PluginServerContext) {
  const journal = new Journal(openDatabase())
  server.handle(dashboardRpc, () => journal.dashboard())
  server.addHook("agent.turn.after", async (event, { paseo }) => observeTurn(journal, paseo, event))
  server.addHook("agent.open.before", async ({ request }, { paseo }) => {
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
  return () => journal.db.close()
}
