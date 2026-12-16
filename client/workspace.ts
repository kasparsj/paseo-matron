import type { PluginWorkspaceCommandContext } from "@getpaseo/plugin/client"
import type { Approval } from "./approval.ts"

type Workspace = PluginWorkspaceCommandContext["workspace"]
export type WorkspaceRequest = { ref: Workspace["ref"], projectId: string, marker: object }
export type WorkspaceNavigation = ReturnType<typeof createWorkspaceNavigation>

export function matchesWorkspace(request: WorkspaceRequest, workspace: {
  id: string, projectId: string, hostId?: string, background?: boolean, archivingAt?: string | null,
} | null) {
  return !!workspace && workspace.id === request.ref.id && workspace.projectId === request.projectId &&
    (workspace.hostId === undefined || workspace.hostId === request.ref.hostId) &&
    !workspace.background && !workspace.archivingAt
}

// Only this client can resolve the URL. A locked command keeps just the reminder.
export function createWorkspaceNavigation(approval: Pick<Approval, "marker">) {
  let pending: { lookup: string, expiresAt: number, entry: WorkspaceRequest | "locked" } | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let version = 0
  const listeners = new Set<() => void>()

  function discard() {
    clearTimeout(timer)
    pending = undefined
  }

  function clear() {
    discard()
    version++
    for (const listener of listeners) listener()
  }

  return {
    clear,
    version: () => version,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    request(workspace: Workspace) {
      clear()
      const { ref, hostId, projectId } = workspace
      if (!globalThis.crypto?.randomUUID || !hostId || !projectId || !workspace.id ||
        ref?.hostId !== hostId || ref.id !== workspace.id || ref.kind !== "workspace" ||
        workspace.background || workspace.archivingAt) return
      const marker = approval.marker(hostId)
      const lookup = crypto.randomUUID()
      const entry = marker ? { ref, projectId, marker } : "locked"
      pending = { lookup, expiresAt: Date.now() + 60_000, entry }
      timer = setTimeout(discard, 60_000)
      return { lookup }
    },
    consume(lookup: string | undefined, serverId: string) {
      if (!pending || lookup !== pending.lookup) return
      const { entry, expiresAt } = pending
      discard()
      if (Date.now() >= expiresAt) return
      if (entry === "locked") return entry
      if (entry.ref.hostId === serverId && approval.marker(serverId) === entry.marker) return entry
    },
  }
}
