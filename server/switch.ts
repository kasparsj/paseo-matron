import { randomBytes } from "node:crypto"
import type { Source } from "../shared/native.ts"
import type { SwitchReply, SwitchRequest } from "../shared/switch.ts"
import { backend, origin } from "./backend.ts"
import { claimPair, commitConnection, identity, startPair, status, switchStandalone } from "./connected.ts"

type Step = { scope: string, expiresAt: number, busy?: boolean } & (
  | { kind: "pairing", endpoint: string, account: string, poll: string }
  | { kind: "review", source: Source, token: string }
  | { kind: "local" }
)

const error = (message: string) => ({ state: "error", message } as const)
const expired = error("This request expired or the Journal changed. Refresh and try again.")
const pending = error("Resolve pending local worker attempts before switching.")
const cleanup = " Check Matron for an issued device and revoke it if unused."

// Paseo requires daemon.manage for plugin RPCs. Tickets bind the confirmation to
// one reviewed change. They never authorize a viewer or carry a Journal token.
export function switches(home: string, signedCount = () => 0) {
  const steps = new Map<string, Step>()
  let starting = 0
  let closed = false
  function sweep() {
    for (const [ticket, step] of steps) if (step.expiresAt <= Date.now()) steps.delete(ticket)
  }
  const timer = setInterval(sweep, 15000)
  timer.unref()
  function issue(step: Step) {
    const ticket = randomBytes(32).toString("hex")
    steps.set(ticket, step)
    return { ticket, expiresAt: step.expiresAt }
  }

  async function handle(input: SwitchRequest): Promise<SwitchReply> {
    const { scope } = input
    try {
      sweep()
      const current = backend(home)
      if (closed || current.scope !== scope) return expired
      if (input.action === "pair" || input.action === "local") {
        if (steps.size + starting + signedCount() >= 16) return error("Too many setup requests. Try again later.")
        if (input.action === "local") {
          if (current.mode !== "connected") return expired
          return { state: "local", ...issue({ kind: "local", scope, expiresAt: Date.now() + 120000 }) }
        }
        const account = input.account.trim()
        if (!account || current.mode !== "standalone") return error("Select Local and enter your Matron account name.")
        let endpoint
        try {
          endpoint = origin(input.endpoint.trim())
        } catch {
          return error("Enter the HTTPS Journal origin without a path, query or credentials.")
        }
        const before = status(home)
        if (before.mode !== "standalone" || before.scope !== scope) return expired
        if (before.pending.length) return pending
        starting++
        try {
          const started = Date.now()
          const pair = await startPair(endpoint)
          const expiresAt = started + Math.min(600, pair.expires_in) * 1000
          if (closed || backend(home).scope !== scope || expiresAt <= Date.now()) return expired
          return { state: "pairing", code: pair.pair_code, ...issue({
            kind: "pairing", scope, endpoint, account, poll: pair.poll_token, expiresAt,
          }) }
        } finally {
          starting--
        }
      }

      const { ticket } = input
      const step = steps.get(ticket)
      if (!step || step.scope !== scope) return expired
      if (input.action === "cancel") {
        steps.delete(ticket)
        return { state: "canceled" }
      }
      if (step.busy || (input.action === "check") !== (step.kind === "pairing")) return expired
      step.busy = true
      const active = () => !closed && steps.get(ticket) === step && step.expiresAt > Date.now()
      try {
        if (input.action === "check" && step.kind === "pairing") {
          const { endpoint, account } = step
          const pair = await claimPair(endpoint, step.poll)
          if (!active() || backend(home).scope !== scope) return expired
          if (pair.status === "pending") {
            step.busy = false
            return { state: "pending" }
          }
          const accountId = await identity({ endpoint, account, token: pair.token })
          if (!active() || backend(home).scope !== scope) return expired
          const source = { endpoint, account, accountId, deviceId: pair.device_id }
          return { state: "review", source, ...issue({
            kind: "review", scope, source, token: pair.token, expiresAt: Date.now() + 120000,
          }) }
        }
        if (step.kind === "pairing") return expired
        if (step.kind === "local")
          return { state: "changed", mode: "standalone", scope: switchStandalone(home, scope) }
        const next = await commitConnection(home, scope, step.source, step.token, active)
        return { state: "changed", mode: "connected", scope: next }
      } finally {
        if (step.busy) steps.delete(ticket)
      }
    } catch (cause) {
      // Never pass through network responses, filesystem errors or credentials.
      if (cause instanceof Error && cause.message === "Resolve pending attempts before switching")
        return error(pending.message + cleanup)
      if (cause instanceof Error && cause.message === "Journal account mismatch")
        return error("The approving Matron account does not match." + cleanup)
      if (input.action === "pair") return error("Could not start pairing. Check the Journal address and host permissions.")
      return error("Could not verify the switch. Refresh to check the current Journal." + cleanup)
    }
  }

  function close() {
    closed = true
    clearInterval(timer)
    steps.clear()
  }
  function size() {
    sweep()
    return steps.size + starting
  }
  return { handle, close, reset: () => steps.clear(), size }
}
