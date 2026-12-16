import { randomUUID } from "node:crypto"
import type { PluginHandlerContext } from "@getpaseo/plugin/server"
import type { Source } from "../shared/native.ts"
import {
  handoffLifetimeMs, setupMessage, setupRpc,
  type FirstSession, type SetupIntent, type SetupReply, type SetupRequest,
} from "../shared/switch.ts"
import { backend, binding, origin } from "./backend.ts"
import { claimPair, commitConnection, identity, startPair, status } from "./connected.ts"
import { challenges, importKey, nonce, verify, type PublicKey } from "./proof.ts"
import { switches } from "./switch.ts"

type Target = Pick<SetupIntent, "localScope" | "serverId" | "endpoint" | "account" | "publicKey">
type Step = {
  target: Target
  key: PublicKey
  expiresAt: number
  busy: boolean
} & (
  | { kind: "start" }
  | { kind: "pairing", ticket: string, poll: string }
  | { kind: "review", ticket: string, source: Source, token: string }
)

const denied = { state: "error", reason: "denied" } as const
const pending = { state: "error", reason: "pending-work" } as const

export function signedSetup(home: string, pluginInstance: string,
  reserve: (first: FirstSession, key: PublicKey, expectedBinding: string) => void) {
  // A fresh signing key identifies one setup, including competing pair challenges.
  const steps = new Map<string, Step>()
  const proofs = challenges<{ intent: SetupIntent, step: Step }>()
  const legacy = switches(home, () => {
    sweep()
    return steps.size
  })
  let closed = false
  let inFlight = 0

  function local(target: Target) {
    const selected = backend(home)
    return !closed && selected.mode === "standalone" && selected.scope === target.localScope
  }

  function sweep() {
    for (const [id, step] of steps) if (step.expiresAt <= Date.now()) steps.delete(id)
    proofs.retire(({ step }) => step.expiresAt <= Date.now())
  }
  const timer = setInterval(() => {
    sweep()
    // Discard secrets after an external selection change, even while idle.
    const step = steps.values().next().value
    if (step) {
      try { if (!local(step.target)) reset() } catch { reset() }
    }
  }, 15000)
  timer.unref()

  function eligible(intent: SetupIntent, step: Step) {
    const { target } = step
    if (!local(target) || step.expiresAt <= Date.now() ||
        intent.serverId !== target.serverId || intent.localScope !== target.localScope ||
        intent.endpoint !== target.endpoint || intent.account !== target.account ||
        intent.publicKey !== target.publicKey) return false
    if (intent.action === "pair")
      return step.kind === "start" && !steps.has(target.publicKey) && steps.size + legacy.size() < 16
    if (step.kind === "start" || steps.get(target.publicKey) !== step || intent.ticket !== step.ticket) return false
    if (intent.action === "cancel") return true
    if (step.busy) return false
    if (intent.action === "check") return step.kind === "pairing"
    return intent.action === "confirm" && step.kind === "review" &&
      intent.accountId === step.source.accountId && intent.deviceId === step.source.deviceId
  }

  function drop(step: Step) {
    if (steps.get(step.target.publicKey) === step) steps.delete(step.target.publicKey)
    proofs.retire(proof => proof.step === step)
  }

  async function advance(step: Step, deadline: number): Promise<SetupReply> {
    const { target, key } = step
    const { endpoint, account, localScope, publicKey } = target
    const active = () => steps.get(publicKey) === step && local(target) &&
      Date.now() < Math.min(step.expiresAt, deadline)
    try {
      const before = status(home)
      if (before.mode !== "standalone" || !active()) return denied
      if (before.pending.length) return pending
      if (step.kind === "start") {
        const started = Date.now()
        const pair = await startPair(endpoint)
        const expiresAt = started + Math.min(600, pair.expires_in) * 1000
        if (!active() || expiresAt <= Date.now()) return denied
        const ticket = nonce()
        steps.set(publicKey, { kind: "pairing", target, key, ticket, expiresAt, busy: false, poll: pair.poll_token })
        return { state: "pairing", ticket, code: pair.pair_code, expiresAt }
      }
      if (step.kind === "pairing") {
        const pair = await claimPair(endpoint, step.poll)
        if (!active()) return denied
        if (pair.status === "pending") {
          step.busy = false
          return { state: "pending" }
        }
        const accountId = await identity({ endpoint, account, token: pair.token })
        if (!active()) return denied
        const source = { endpoint, account, accountId, deviceId: pair.device_id }
        const ticket = nonce()
        const expiresAt = Date.now() + 120000
        steps.set(publicKey, { kind: "review", target, key, ticket, expiresAt, busy: false, source, token: pair.token })
        return { state: "review", ticket, source: { ...source }, expiresAt }
      }

      const { source, token } = step
      const scope = await commitConnection(home, localScope, source, token, active)
      const expiresAt = Date.now() + handoffLifetimeMs
      const first = { ...target, ...source, pluginInstance, scope, session: randomUUID(), expiresAt }
      reserve(first, key, binding({ ...source, token, scope, mode: "connected" }))
      return { state: "changed", mode: "connected", first }
    } catch (cause) {
      if (!active()) return denied
      if (cause instanceof Error && cause.message === "Resolve pending attempts before switching") return pending
      if (cause instanceof Error && cause.message === "Journal account mismatch")
        return { state: "error", reason: "account-mismatch" }
      return { state: "error", reason: "unavailable" }
    } finally {
      if (step.busy) drop(step)
    }
  }

  async function handle(request: SetupRequest, { paseo }: PluginHandlerContext): Promise<SetupReply> {
    if (closed || inFlight >= 32) return denied
    inFlight++
    try {
      sweep()
      const parsed = setupRpc.input.safeParse(request)
      if (!parsed.success) return denied
      const input = parsed.data
      if (input.action === "challenge") {
        const { intent } = input
        const { serverId, endpoint, account, localScope, publicKey } = intent
        if (!local(intent) || origin(endpoint) !== endpoint) return denied
        const target = { serverId, endpoint, account, localScope, publicKey }
        const step: Step | undefined = intent.action === "pair"
          ? { kind: "start", target, key: await importKey(publicKey), expiresAt: Infinity, busy: false }
          : steps.get(publicKey)
        if (!step || (await paseo.hosts.list()).self.serverId !== serverId || !eligible(intent, step)) return denied
        return proofs.issue(pluginInstance, { intent, step }, step.expiresAt) ?? denied
      }

      const entry = proofs.get(input.nonce)
      if (!entry) return denied
      const { intent, step } = entry.value
      const { target, key } = step
      const { publicKey } = target
      if (!await verify(key, setupMessage(intent, entry.challenge), input.signature) ||
          (await paseo.hosts.list()).self.serverId !== target.serverId ||
          proofs.get(input.nonce) !== entry || !eligible(intent, step)) return denied

      // No await between the final check and taking the step. A cancellation
      // remains valid while the claim or the final identity check is in flight.
      if (intent.action === "cancel") {
        drop(step)
        return { state: "canceled" }
      }
      proofs.retire(p => p.intent.publicKey === publicKey && p.intent.action === intent.action)
      step.busy = true
      steps.set(publicKey, step)
      return await advance(step, entry.challenge.expiresAt)
    } catch {
      return denied
    } finally {
      inFlight--
    }
  }

  function reset() {
    proofs.clear()
    steps.clear()
    legacy.reset()
  }
  function close() {
    closed = true
    clearInterval(timer)
    reset()
    legacy.close()
  }
  return { handle, legacy: legacy.handle, reset, close }
}
