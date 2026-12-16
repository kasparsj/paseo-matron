import type { Source } from "../shared/native.ts"
import {
  setupIntent,
  type FirstSession, type SetupIntent, type SetupReply, type SetupRequest, type SwitchReply,
} from "../shared/switch.ts"
import type { FirstViewerReply, FirstViewerRequest, ViewerReply, ViewerRequest } from "../shared/viewer.ts"
import type { Viewer } from "./proof.ts"
import { createWorkspaceShortcuts, type WorkspaceShortcuts } from "./workspace.ts"

type Target = Omit<Extract<SetupIntent, { action: "pair" }>, "action" | "publicKey">
type Step = Extract<SetupReply, { state: "pairing" | "review" }>
export type DashboardSession = {
  viewer: Viewer, id: string, seq: number, expiresAt?: number, source?: Source, hostDevice?: boolean,
  reading?: Promise<void>, shortcuts?: WorkspaceShortcuts,
}
type Dashboard = {
  serverId: string, scope: string, session: DashboardSession, source: Source, marker: object,
  parked: boolean, clearShortcuts: () => void,
}
type Handoff = { first: FirstSession, viewer: Viewer }
export type Approval = ReturnType<typeof createApproval>
export type Setup = ReturnType<Approval["begin"]>

const errors = {
  denied: "Setup expired or the Journal changed.",
  "account-mismatch": "The approving Matron account does not match.",
  "pending-work": "Resolve pending local worker attempts before switching.",
  unavailable: "Could not verify setup. Check the Journal address and host permissions.",
}

export function sameSource(a: Source, b: Source) {
  return a.endpoint === b.endpoint && a.account === b.account &&
    a.accountId === b.accountId && a.deviceId === b.deviceId
}

function requireValid(condition: boolean) {
  if (!condition) throw Error("Could not verify approval")
}

// The client contribution holds the signing key across navigation, never the displayed records.
export function createApproval() {
  let pluginInstance: string | undefined
  let pending: Setup | undefined
  let committing: Promise<void> | undefined
  let release: (() => void) | undefined
  let handoff: Handoff | undefined
  let dashboard: Dashboard | undefined
  let expiry: ReturnType<typeof setTimeout> | undefined
  let closed = false
  const cleanups = new Set<() => void>()

  function drop() {
    clearTimeout(expiry)
    handoff = undefined
  }

  function begin(target: Target, viewer: Viewer, request: (input: SetupRequest) => Promise<SetupReply>) {
    requireValid(!closed && !pending && !handoff)
    const base = { ...target, publicKey: viewer.publicKey }
    let step: Step | undefined
    let busy = false

    async function prove(intent: SetupIntent, deadline: number) {
      const live = () => (intent.action === "cancel" || pending === operation) && Date.now() < deadline
      requireValid(live())
      const issued = await request({ action: "challenge", intent })
      if (issued.state === "error") return issued
      if (issued.state !== "challenge") throw Error("Missing challenge")
      const { challenge } = issued
      requireValid(live() && challenge.expiresAt > Date.now() && challenge.expiresAt <= deadline)
      pluginInstance ??= challenge.pluginInstance
      requireValid(challenge.pluginInstance === pluginInstance)
      const signature = await viewer.setup(intent, challenge)
      requireValid(live() && challenge.expiresAt > Date.now())
      const reply = await request({ action: "prove", nonce: challenge.nonce, signature })
      if (Date.now() >= challenge.expiresAt) {
        if (reply.state === "pairing" || reply.state === "review") abandon(reply)
        throw Error("Challenge expired")
      }
      return reply
    }

    function abandon(current: Step) {
      if (current.expiresAt > Date.now()) {
        void prove({ ...base, action: "cancel", ticket: current.ticket }, current.expiresAt).catch(() => {})
      }
    }

    function finish() {
      pending = undefined
      release?.()
      release = undefined
      committing = undefined
    }

    function cancel() {
      if (pending !== operation) return
      finish()
      if (step) abandon(step)
    }

    async function run(action: "pair" | "check" | "confirm"): Promise<SwitchReply> {
      requireValid(pending === operation && !busy)
      let intent: SetupIntent
      if (action === "pair" && !step) {
        intent = setupIntent.parse({ ...base, action })
      } else if (action === "check" && step?.state === "pairing") {
        intent = { ...base, action, ticket: step.ticket }
      } else if (action === "confirm" && step?.state === "review") {
        // Keep a background scope refresh from unmounting review before the commit reply.
        committing = new Promise(resolve => { release = resolve })
        const { accountId, deviceId } = step.source
        intent = { ...base, action, ticket: step.ticket, accountId, deviceId }
      } else {
        throw Error("Unexpected setup step")
      }

      busy = true
      try {
        const deadline = step?.expiresAt ?? Infinity
        const reply = await prove(intent, deadline)
        if (pending !== operation || Date.now() >= deadline) {
          if (reply.state === "pairing" || reply.state === "review") abandon(reply)
          throw Error("Setup stopped")
        }
        if (reply.state === "error") {
          cancel()
          return { state: "error", message: errors[reply.reason] }
        }
        if (action === "check" && reply.state === "pending") return reply
        if (action === "pair" && reply.state === "pairing" && reply.expiresAt > Date.now()) {
          step = reply
          return reply
        }
        if (action === "check" && reply.state === "review") {
          const previous = step
          step = reply
          requireValid(reply.ticket !== previous?.ticket && reply.expiresAt > Date.now() &&
            reply.source.endpoint === base.endpoint && reply.source.account === base.account)
          return reply
        }
        if (action === "confirm" && reply.state === "changed" && step?.state === "review") {
          const { first } = reply
          requireValid(first.serverId === base.serverId && first.localScope === base.localScope &&
            first.scope !== base.localScope && first.publicKey === base.publicKey &&
            first.pluginInstance === pluginInstance && sameSource(first, step.source) &&
            first.expiresAt > Date.now())
          finish()
          handoff = { first, viewer }
          expiry = setTimeout(drop, first.expiresAt - Date.now())
          return { state: "changed", mode: "connected", scope: first.scope }
        }
        throw Error("Unexpected setup reply")
      } catch {
        cancel()
        throw Error("Setup failed")
      } finally {
        busy = false
      }
    }

    const operation = { run, cancel }
    pending = operation
    return operation
  }

  function observe(serverId: string, connectedScope?: string) {
    const current = verifiedDashboard()
    if (current && (current.serverId !== serverId || current.scope !== connectedScope)) invalidate(current.session)
    if (handoff && (handoff.first.serverId !== serverId || handoff.first.scope !== connectedScope ||
      handoff.first.expiresAt <= Date.now())) drop()
  }

  function invalidate(session: DashboardSession) {
    session.source = undefined
    session.shortcuts = undefined
    if (dashboard?.session === session) {
      dashboard.clearShortcuts()
      dashboard = undefined
    }
  }

  function verifiedDashboard() {
    if (!dashboard) return
    const { session, source } = dashboard
    if (!session.source || session.expiresAt !== undefined || !sameSource(session.source, source)) {
      invalidate(session)
      return
    }
    return dashboard
  }

  function shortcutsActive(marker: object) {
    const current = verifiedDashboard()
    return current?.marker === marker && !current.parked
  }

  function activate(serverId: string, scope: string, session: DashboardSession) {
    const current = verifiedDashboard()
    if (closed || !session.source || session.expiresAt !== undefined) return
    if (current?.session === session) {
      if (current.serverId !== serverId || current.scope !== scope) {
        invalidate(session)
        return
      }
      current.parked = false
    } else {
      if (current) invalidate(current.session)
      const marker = Object.freeze({})
      const { shortcuts, clear } = createWorkspaceShortcuts(serverId, marker, () => shortcutsActive(marker))
      session.shortcuts = shortcuts
      dashboard = { serverId, scope, session, source: { ...session.source }, marker, parked: false, clearShortcuts: clear }
    }
    return dashboard
  }

  return {
    begin, observe, invalidate,
    waitForCommit: () => committing,
    marker(serverId: string) {
      const current = verifiedDashboard()
      if (current?.serverId === serverId) return current.marker
    },
    activate(serverId: string, scope: string, session: DashboardSession) {
      return !!activate(serverId, scope, session)
    },
    park(serverId: string, scope: string, session: DashboardSession) {
      if (dashboard && dashboard.session !== session) return
      const current = activate(serverId, scope, session)
      if (current) current.parked = true
    },
    resume(serverId: string, scope: string) {
      observe(serverId, scope)
      if (!dashboard?.parked) return
      dashboard.parked = false
      return dashboard.session
    },
    take(serverId: string, scope: string) {
      observe(serverId, scope)
      const saved = handoff
      drop()
      return saved
    },
    schedule(callback: () => void, delay: number) {
      if (closed) return
      const timer = setTimeout(callback, Math.max(0, delay))
      const stop = () => clearTimeout(timer)
      cleanups.add(stop)
      return () => { stop(); cleanups.delete(stop) }
    },
    onClose(cleanup: () => void) {
      cleanups.add(cleanup)
      return () => { cleanups.delete(cleanup) }
    },
    close() {
      closed = true
      if (dashboard) invalidate(dashboard.session)
      pending?.cancel()
      drop()
      for (const cleanup of cleanups) cleanup()
      cleanups.clear()
    },
  }
}

export async function logout(current: DashboardSession, scope: string,
  request: (input: ViewerRequest) => Promise<ViewerReply>) {
  const { reading, id: session } = current
  const seq = ++current.seq
  const signature = await current.viewer.sign(scope, session, seq, "logout")
  const input = { action: "logout", scope, session, seq, signature } as const
  const reply = await request(input)
  // Logout can overtake a read before the daemon accepts its counter.
  if (reading && reply.state === "denied") {
    await reading
    await request(input)
  }
}

export async function firstProjects({ first, viewer }: Handoff,
  request: (input: FirstViewerRequest) => Promise<FirstViewerReply>, active: () => boolean) {
  const { scope, session, expiresAt } = first
  const live = () => active() && Date.now() < expiresAt
  requireValid(live())
  const issued = await request({ action: "challenge", scope, session })
  if (issued.state !== "challenge") throw Error("First access denied")
  const { challenge } = issued
  requireValid(live() && challenge.expiresAt > Date.now() &&
    challenge.expiresAt <= expiresAt &&
    challenge.pluginInstance === first.pluginInstance)
  const signature = await viewer.first(first, challenge)
  requireValid(live() && challenge.expiresAt > Date.now())
  const reply = await request({ action: "prove", nonce: challenge.nonce, signature })
  if (reply.state !== "ready" || !live() || challenge.expiresAt <= Date.now() ||
    reply.view.kind !== "projects" || reply.view.scope !== scope || !sameSource(reply.view.source, first))
    throw Error("First access denied")
  return reply.view
}
