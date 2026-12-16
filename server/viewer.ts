import { randomUUID, webcrypto } from "node:crypto"
import { message, type ViewerReply, type ViewerRequest } from "../shared/viewer.ts"
import { backend } from "./backend.ts"
import { claimPair, identity, readDevice, startPair } from "./connected.ts"

type Session = {
  key: webcrypto.CryptoKey
  seq: number
  busy: boolean
  expiresAt: number
  auth: { poll: string } | { token: string, deviceId: number }
}
const denied = { state: "denied" } as const

export function viewers(home: string, scope: string) {
  const sessions = new Map<string, Session>()
  let starting = 0
  let closed = false
  function current() {
    const c = backend(home)
    if (closed || c.mode !== "connected" || c.scope !== scope) throw Error("Viewer unavailable")
    return c
  }
  function sweep() {
    for (const [id, s] of sessions) if (s.expiresAt <= Date.now()) sessions.delete(id)
  }
  const timer = setInterval(sweep, 15000)
  timer.unref()

  async function handle(input: ViewerRequest): Promise<ViewerReply> {
    if (input.scope !== scope) return denied
    try {
      const c = current()
      sweep()
      if (input.action === "start") {
        if (sessions.size + starting >= 16) return denied
        starting++
        try {
          const key = await webcrypto.subtle.importKey("raw", Buffer.from(input.publicKey, "hex"),
            { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"])
          const started = Date.now()
          const pair = await startPair(c.endpoint)
          current()
          const session = randomUUID()
          const expiresAt = started + Math.min(pair.expires_in, 600) * 1000
          sessions.set(session, { key, seq: 0, busy: false, expiresAt, auth: { poll: pair.poll_token } })
          return { state: "pairing", session, expiresAt, code: pair.pair_code }
        } finally {
          starting--
        }
      }

      const { session, seq, action, signature } = input
      const id = "id" in input ? input.id : undefined
      const s = sessions.get(session)
      if (!s || seq !== s.seq + 1) return denied
      const valid = await webcrypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, s.key,
        Buffer.from(signature, "hex"), Buffer.from(message(scope, session, seq, action, id)))
      const active = () => sessions.get(session) === s && s.expiresAt > Date.now()
      // Consume the counter synchronously after verification, including concurrent duplicates.
      if (!valid || !active() || seq !== s.seq + 1) return denied
      if (action === "logout") {
        sessions.delete(session)
        return { state: "closed" }
      }
      if (s.busy) return denied
      s.seq = seq
      s.busy = true
      try {
        current()
        if (action === "claim" && "poll" in s.auth) {
          const reply = await claimPair(c.endpoint, s.auth.poll)
          current()
          if (!active()) return denied
          if (reply.status === "pending") return { state: "pending" }
          s.auth = { token: reply.token, deviceId: reply.device_id }
          s.expiresAt = Date.now() + 15 * 60 * 1000
        } else if (action === "claim" || "poll" in s.auth) {
          throw Error("Invalid viewer state")
        }
        // Both devices must still belong to the configured account. Only the viewer
        // credential reads records, so Journal applies that device's visibility rules.
        if (await identity(c) !== c.accountId || !active()) throw Error("Connection unavailable")
        current()
        const view = await readDevice(home, { ...c, ...s.auth }, action === "claim" ? "projects" : action, id)
        if (await identity(c) !== c.accountId || !active()) throw Error("Connection unavailable")
        current()
        return { state: "ready", view, expiresAt: s.expiresAt }
      } catch {
        sessions.delete(session)
        return denied
      } finally {
        s.busy = false
      }
    } catch {
      return denied
    }
  }
  return { handle, close() {
    closed = true
    clearInterval(timer)
    sessions.clear()
  } }
}
