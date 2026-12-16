import type { PluginHandlerContext, PluginHookEvents } from "@getpaseo/plugin/server"
import type { Mission } from "../shared/model.ts"
import type { Journal } from "./journal.ts"
import { observe, type Transport, type Worker } from "./dispatch.ts"

type Paseo = PluginHandlerContext["paseo"]
type Destination = Omit<Mission["target"], "task">

async function inspect(paseo: Paseo, agentId: string): Promise<Worker | null> {
  const { self } = await paseo.hosts.list()
  const ref = paseo.agents.ref(agentId)
  const snapshot = await ref.refresh()
  if (!snapshot?.agent.workspaceId || snapshot.agent.id !== agentId) return null
  // The local Codex route was verified only in auto mode.
  if (snapshot.agent.provider === "codex" && snapshot.agent.currentModeId !== "auto") return null
  const workspace = await paseo.workspaces.ref(snapshot.agent.workspaceId).refresh()
  if (!workspace || workspace.id !== snapshot.agent.workspaceId || workspace.archivingAt ||
      workspace.background || workspace.workspaceDirectory !== snapshot.agent.cwd) return null
  const page = await ref.timeline.refetch({ limit: 100, projection: "canonical" })
  const { agent } = snapshot
  if (page.agentId !== agentId || page.error || page.gap || page.hasOlder || page.hasNewer ||
      page.reset || page.staleCursor || agent.archivedAt || agent.background) return null
  const messages = page.entries.flatMap(({ item, turnId }) => {
    if (item.type !== "user_message") return []
    return [{
      messageId: item.messageId === item.clientMessageId ? item.messageId ?? "" : "",
      text: item.text,
      turnId: turnId ?? "",
    }]
  })
  return {
    serverId: self.serverId, agentId, workspaceId: snapshot.agent.workspaceId, runtime: agent.provider + "/" + agent.model,
    complete: true,
    empty: !page.entries.length && (agent.status === "idle" || agent.status === "closed") &&
      !agent.lastUserMessageAt && !agent.activeTurn && !agent.pendingPermissions.length,
    messages,
  }
}

export function localTransport(paseo: Paseo, route: Destination): Transport {
  const { serverId, workspaceId, runtime } = route
  return {
    serverId, workspaceId, runtime,
    async available() {
      if ((await paseo.hosts.list()).self.serverId !== serverId) return false
      const workspace = await paseo.workspaces.ref(workspaceId).refresh()
      return workspace?.id === workspaceId && !workspace.archivingAt && !workspace.background
    },
    async create(agentId, idempotencyKey) {
      const worker = await paseo.workspaces.ref(workspaceId).agents.create({
        config: { provider: runtime, ...(runtime.startsWith("codex/") ? { modeId: "auto" } : {}) },
        agentId, idempotencyKey, title: "Matron worker",
      })
      return worker.id
    },
    inspect: agentId => inspect(paseo, agentId),
    send: (agentId, text, messageId) =>
      paseo.agents.ref(agentId).send(text, { messageId, activeTurnBehavior: "queue" }),
  }
}

// A notification can only reconcile an existing, bound opening task.
export async function observeTurn(journal: Journal, paseo: Paseo, event: PluginHookEvents["agent.turn.after"]) {
  const { agent, turnId, outcome } = event
  if (!turnId || agent.background || !agent.workspaceId) return
  const row = journal.db.prepare(`
    SELECT num, json_extract(body, '$.attempts[#-1].id') AS attempt FROM missions
    WHERE json_extract(body, '$.attempts[#-1].agentId')=?
      AND json_extract(body, '$.attempts[#-1].target.workspaceId')=?
      AND json_extract(body, '$.attempts[#-1].dispatch.messageId') IS NOT NULL
      AND json_extract(body, '$.attempts[#-1].dispatch.outcome') IS NULL
  `).get(agent.id, agent.workspaceId)
  if (!row) return
  const worker = await inspect(paseo, agent.id).catch(() => null)
  observe(journal, Number(row.num), String(row.attempt), worker, { turnId, outcome: outcome.kind })
}
