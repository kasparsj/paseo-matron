import type { PluginWorkspaceCommandContext } from "@getpaseo/plugin/client"
import { missionId, projectId } from "../shared/native.ts"
import type { Approval } from "./approval.ts"

type Workspace = PluginWorkspaceCommandContext["workspace"]
export type WorkspaceRequest = { ref: Workspace["ref"], projectId: string, marker: object }
export type WorkspaceNavigation = ReturnType<typeof createWorkspaceNavigation>
export type Destination = { projectId: string, missionId?: string }
export type WorkspaceShortcuts = ReturnType<typeof createWorkspaceShortcuts>["shortcuts"]

export function createWorkspaceShortcuts(hostId: string, marker: object, active: () => boolean) {
  const suggestions = new Map<string, string>()
  const pairs = new Map<string, Required<Destination>>()
  let owner: (() => boolean) | undefined = active
  const owns = (request: WorkspaceRequest) => owner?.() && request.marker === marker &&
    request.ref.hostId === hostId && request.ref.kind === "workspace" && !!request.ref.id && !!request.projectId
  const projectKey = (request: WorkspaceRequest) => JSON.stringify([hostId, request.projectId])
  const workspaceKey = (request: WorkspaceRequest) => JSON.stringify([hostId, request.projectId, request.ref.id])

  function retainProjects(keep: (id: string) => boolean) {
    for (const [key, id] of suggestions) {
      if (!keep(id)) suggestions.delete(key)
    }
    for (const [key, pair] of pairs) {
      if (!keep(pair.projectId)) pairs.delete(key)
    }
  }

  return {
    clear() {
      owner = undefined
      suggestions.clear()
      pairs.clear()
    },
    shortcuts: {
      get(request: WorkspaceRequest): Destination | undefined {
        if (!owns(request)) return
        const pair = pairs.get(workspaceKey(request))
        if (pair) return { ...pair }
        const suggestion = suggestions.get(projectKey(request))
        if (suggestion) return { projectId: suggestion }
      },
      suggestion(request: WorkspaceRequest) {
        if (owns(request)) return suggestions.get(projectKey(request))
      },
      remember(request: WorkspaceRequest, destination: Destination) {
        if (!owns(request) || !projectId.safeParse(destination.projectId).success) return
        if (destination.missionId === undefined) {
          suggestions.set(projectKey(request), destination.projectId)
        } else if (missionId.safeParse(destination.missionId).success) {
          pairs.set(workspaceKey(request), { projectId: destination.projectId, missionId: destination.missionId })
        }
      },
      forget(request: WorkspaceRequest, kind: "project" | "mission") {
        if (!owns(request)) return
        if (kind === "project") suggestions.delete(projectKey(request))
        else pairs.delete(workspaceKey(request))
      },
      prune(projects: string[]) {
        if (!owner?.()) return
        const visible = new Set(projects)
        retainProjects(id => visible.has(id))
      },
      invalidateProject(project: string) {
        if (owner?.()) retainProjects(id => id !== project)
      },
      invalidateMission(destination: Destination) {
        if (!owner?.()) return
        for (const [key, pair] of pairs) {
          if (pair.projectId === destination.projectId && pair.missionId === destination.missionId)
            pairs.delete(key)
        }
      },
    },
  }
}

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
