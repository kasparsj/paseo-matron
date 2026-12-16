// Run locally as the daemon operator. This is deliberately absent from the RPC and tool surface.
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { openDatabase, standalone } from "./database.ts"
import { Journal } from "./journal.ts"

const [home, workspaceId, agentId, expectedRevision] = process.argv.slice(2)
if (!home || !workspaceId || !agentId || !/^\d+$/.test(expectedRevision ?? "")) {
  throw Error("Usage: bind.ts ABSOLUTE_DAEMON_HOME WORKSPACE_ID AGENT_ID CURRENT_OWNERSHIP_REVISION")
}
const generation = standalone(home)
const serverId = readFileSync(join(home, "server-id"), "utf8").trim()
const db = openDatabase(home, generation)
try {
  console.log(new Journal(db).bind({ serverId, workspaceId, agentId }, Number(expectedRevision)))
} finally {
  db.close()
}
