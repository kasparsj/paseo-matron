import { randomUUID } from "node:crypto"
import type { PluginHandlerContext } from "@getpaseo/plugin/server"
import type { NativeView } from "../shared/native.ts"
import type { FirstSession } from "../shared/switch.ts"
import {
  firstMessage, firstViewerRpc, message, type FirstViewerReply, type FirstViewerRequest,
  type ViewerReply, type ViewerRequest,
} from "../shared/viewer.ts"
import { backend, type Connection } from "./backend.ts"
import { claimPair, identity, readDevice, startPair } from "./connected.ts"
import { challenges, importKey, verify, type PublicKey } from "./proof.ts"

type Session = {
  key: PublicKey
  seq: number
  busy: boolean
  // Only unfinished pairing and first-read reservations have deadlines.
  expiresAt: number | null
  auth: { poll: string } | { token: string, deviceId: number } | { first: FirstSession } | { host: true }
}
const denied = { state: "denied" } as const

function connectionBinding(home: string, scope: string) {
  const c = backend(home)
  if (c.mode !== "connected" || c.scope !== scope) throw Error("Viewer unavailable")
  return c.binding
}

export function viewers(home: string, scope: string, pinned = connectionBinding(home, scope)) {
  const sessions = new Map<string, Session>()
  const proofs = challenges<Session>()
  let starting = 0
  let inFlight = 0
  let closed = false
  function reset() {
    proofs.clear()
    sessions.clear()
  }
  function current() {
    const c = backend(home)
    if (closed || c.mode !== "connected" || c.scope !== scope || c.binding !== pinned)
      throw Error("Viewer connection changed")
    return c
  }
  function sweep() {
    for (const [id, s] of sessions) if (s.expiresAt !== null && s.expiresAt <= Date.now()) sessions.delete(id)
    proofs.retire(s => s.expiresAt !== null && s.expiresAt <= Date.now())
  }
  function pendingCount() {
    return [...sessions.values()].filter(s => s.expiresAt !== null).length + starting
  }

  // Closed clients can disappear without signing out. Only an authenticated
  // read can displace an old session, never an unauthenticated pairing request.
  function remember(id: string, session: Session) {
    if (session.expiresAt !== null) {
      const active = [...sessions].filter(([, s]) => s.expiresAt === null)
      if (active.length >= 16) {
        const oldest = active.find(([, s]) => !s.busy)
        if (!oldest) throw Error("All viewer slots busy")
        sessions.delete(oldest[0])
      }
      session.expiresAt = null
    }
    sessions.delete(id)
    sessions.set(id, session)
  }

  const timer = setInterval(() => {
    sweep()
    // A CLI disconnect can happen without another RPC.
    if (sessions.size) {
      try { current() } catch { reset() }
    }
  }, 15000)
  timer.unref()

  function reserve(first: FirstSession, key: PublicKey, expectedBinding: string) {
    const c = current()
    sweep()
    if (c.binding !== expectedBinding || first.scope !== scope || first.endpoint !== c.endpoint ||
        first.account !== c.account || first.accountId !== c.accountId || first.deviceId !== c.deviceId ||
        first.expiresAt <= Date.now() || pendingCount() >= 16 || sessions.has(first.session))
      throw Error("Viewer reservation unavailable")
    // Only the selected backend owns the host bearer. Keep a private copy of the public handoff.
    sessions.set(first.session, { key, seq: 0, busy: false, expiresAt: first.expiresAt, auth: { first: { ...first } } })
  }

  async function read(c: Connection, s: Session, active: () => boolean, kind: NativeView["kind"], id?: string) {
    // Check both the host and the reading device. A same-account replacement
    // passes /me, so also check the pinned binding between Journal requests.
    if ("poll" in s.auth || await identity(c) !== c.accountId || !active()) throw Error("Connection unavailable")
    current()
    const device = "token" in s.auth ? { ...c, ...s.auth } : c
    const view = await readDevice(home, device, kind, id, selected => selected.binding === pinned && active())
    current()
    if (!active() || await identity(c) !== c.accountId || !active()) throw Error("Connection unavailable")
    return view
  }

  async function first(request: FirstViewerRequest, context: PluginHandlerContext): Promise<FirstViewerReply> {
    if (closed || inFlight >= 32) return denied
    inFlight++
    try {
      sweep()
      const parsed = firstViewerRpc.input.safeParse(request)
      if (!parsed.success) return denied
      const input = parsed.data
      const entry = input.action === "prove" ? proofs.get(input.nonce) : undefined
      const s = input.action === "challenge" ? sessions.get(input.session) : entry?.value
      if (!s || s.busy || !("first" in s.auth)) return denied
      const handoff = s.auth.first
      const active = () => sessions.get(handoff.session) === s && handoff.expiresAt > Date.now() &&
        (!entry || entry.challenge.expiresAt > Date.now())
      if (input.action === "prove" &&
          (!entry || !await verify(s.key, firstMessage(handoff, entry.challenge), input.signature))) return denied
      if ((await context.paseo.hosts.list()).self.serverId !== handoff.serverId) return denied
      if (input.action === "challenge") {
        current()
        if (input.scope !== scope || !active() || s.busy || s.seq !== 0) return denied
        return proofs.issue(handoff.pluginInstance, s, handoff.expiresAt) ?? denied
      }
      const c = current()
      if (!entry || proofs.get(input.nonce) !== entry || !active() || s.busy || s.seq !== 0) return denied
      proofs.retire(value => value === s)
      s.busy = true
      s.seq = 1
      try {
        const view = await read(c, s, active, "projects")
        current()
        if (!active() || view.kind !== "projects") throw Error("First read unavailable")
        remember(handoff.session, s)
        s.auth = { host: true }
        return { state: "ready", view }
      } catch {
        sessions.delete(handoff.session)
        return denied
      } finally {
        s.busy = false
      }
    } catch {
      return denied
    } finally {
      inFlight--
    }
  }

  async function handle(input: ViewerRequest): Promise<ViewerReply> {
    if (input.scope !== scope || closed || inFlight >= 32) return denied
    inFlight++
    try {
      const c = current()
      sweep()
      if (input.action === "start") {
        if (pendingCount() >= 16) return denied
        starting++
        try {
          const key = await importKey(input.publicKey)
          current()
          const started = Date.now()
          const pair = await startPair(c.endpoint)
          current()
          const session = randomUUID()
          const expiresAt = started + Math.min(pair.expires_in, 600) * 1000
          if (expiresAt <= Date.now()) return denied
          sessions.set(session, { key, seq: 0, busy: false, expiresAt, auth: { poll: pair.poll_token } })
          return { state: "pairing", session, expiresAt, code: pair.pair_code }
        } finally {
          starting--
        }
      }

      const { session, seq, action, signature } = input
      const id = "id" in input ? input.id : undefined
      const s = sessions.get(session)
      if (!s || "first" in s.auth || seq !== s.seq + 1) return denied
      const valid = await verify(s.key, message(scope, session, seq, action, id), signature)
      const active = () => sessions.get(session) === s && (s.expiresAt === null || s.expiresAt > Date.now())
      // Consume the counter synchronously after verification, including concurrent duplicates.
      if (!valid || !active() || seq !== s.seq + 1) return denied
      if (action === "logout") {
        sessions.delete(session)
        return { state: "closed" }
      }
      if (s.busy || (action === "claim") !== ("poll" in s.auth)) return denied
      s.seq = seq
      s.busy = true
      try {
        current()
        if ("poll" in s.auth) {
          const reply = await claimPair(c.endpoint, s.auth.poll)
          current()
          if (!active()) return denied
          if (reply.status === "pending") return { state: "pending" }
          s.auth = { token: reply.token, deviceId: reply.device_id }
        }
        const view = await read(c, s, active, action === "claim" ? "projects" : action, id)
        current()
        if (!active()) return denied
        remember(session, s)
        return { state: "ready", view }
      } catch {
        sessions.delete(session)
        return denied
      } finally {
        s.busy = false
      }
    } catch {
      return denied
    } finally {
      inFlight--
    }
  }
  return { handle, first, reserve, reset, close() {
    closed = true
    clearInterval(timer)
    reset()
  } }
}
