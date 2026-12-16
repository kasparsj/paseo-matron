import { randomUUID } from "node:crypto"
import { isDeepStrictEqual as same } from "node:util"
import { decision, type Attempt, type Coordinator, type Mission } from "../shared/model.ts"
import type { Journal } from "./journal.ts"
import { readPullRequest } from "./pull-request.ts"
import { apply, blockers } from "./rules.ts"

type Scope = Mission["decisions"][number]["scope"]
type Route = Omit<Mission["target"], "task">
type State = NonNullable<Attempt["dispatch"]>
export type Turn = { turnId: string; outcome: NonNullable<State["outcome"]> }
export type Worker = Route & {
  agentId: string
  complete: boolean
  empty: boolean
  messages: { messageId: string; text: string; turnId: string }[]
}

export interface Transport extends Route {
  available(): Promise<boolean>
  create(agentId: string, key: string): Promise<string>
  inspect(agentId: string): Promise<Worker | null>
  send(agentId: string, text: string, messageId: string): Promise<void>
}

// Only a trusted operator adapter may call this. No RPC, tool or hook accepts decisions.
export function decide(
  journal: Journal,
  num: number,
  input: { missionId: string; revision: number; scope: Scope; answer: "approved" | "denied" | "revoked" },
  expectedRevision: number,
  owner?: Coordinator,
) {
  if ("source" in input || "time" in input) throw Error("Unexpected decision provenance")
  const { missionId, ...answer } = input
  const d = decision.parse({ ...answer, source: "operator", time: new Date().toISOString() })
  journal.transition(num, d.scope.kind + " " + d.answer, m => {
    if (owner) journal.authorize(owner)
    if (m.id !== missionId || m.revision !== expectedRevision || m.planRevision !== d.revision)
      throw Error("Stale decision")
    if (d.scope.kind === "launch" ? !same(m.target, d.scope.target) : !same(m.pr, d.scope.pr))
      throw Error("Wrong decision scope")
    m.decisions.push(d)
  }, "operator")
}

// Notifications can name a mission but never supply PR facts. Invalidate the old
// result before I/O, including when a process dies or reads finish out of order.
export async function refreshPullRequest(journal: Journal, num: number, request = fetch) {
  const token = randomUUID()
  const pr = journal.transition(num, "Checking pull request", m => {
    if (!m.pr) throw Error("No pull request")
    m.checkingPr = token
    return m.pr
  })
  const fact = await readPullRequest(pr, request)
  return journal.transition(num, "Pull request " + fact.state, m => {
    if (m.checkingPr !== token || !same(pr, m.pr)) return false
    delete m.checkingPr
    const last = m.observations.at(-1)
    if (!last || !same({ ...last, time: fact.time }, fact)) m.observations.push(fact)
    else last.time = fact.time
    return fact.verified
  })
}

function matches(target: Route, route: Route) {
  return target.serverId === route.serverId && target.workspaceId === route.workspaceId &&
    target.runtime === route.runtime
}

function managed(m: Mission, id: string) {
  const a = m.attempts.at(-1)
  if (a?.id !== id || !a.dispatch || a.planRevision !== m.planRevision || !same(m.target, a.target))
    throw Error("No matching managed attempt")
  return { a, state: a.dispatch }
}

function mergeParents(m: Mission, all: Mission[]) {
  return m.depends_on.filter(d => d.gate === "pr_merged")
    .map(d => all.find(p => p.key === d.outcome)!)
}

// Decisions are append-only. A later approval must not revive an earlier action.
function decisionVersions(m: Mission, all: Mission[]) {
  return [m, ...mergeParents(m, all)].map(mission => mission.decisions.length)
}

export function observe(
  journal: Journal, num: number, id: string, worker: Worker | null, event?: Turn, revision?: number,
) {
  return journal.transition(num, "Reconciled worker " + id, m => {
    if (!event && revision !== undefined && m.revision !== revision) return false
    const { a, state } = managed(m, id)
    if (a.report || state.outcome || a.creation === "pending") return false
    if (!worker || !worker.complete || !matches(a.target, worker) || worker.agentId !== state.expectedAgentId) {
      state.waiting = "Worker or full history unavailable"
      return false
    }
    if (!state.messageId) {
      if (!worker.empty || worker.messages.length) {
        state.waiting = "Expected an unused worker"
        return false
      }
      a.agentId = worker.agentId
      a.creation = "bound"
      delete state.waiting
      return true
    }
    const [message] = worker.messages
    if (worker.messages.length !== 1 || worker.empty || !message.turnId ||
        message.messageId !== state.messageId || message.text !== a.target.task ||
        (state.turnId && state.turnId !== message.turnId)) {
      state.waiting = "Opening task could not be verified"
      return false
    }
    delete state.waiting
    a.delivery = "received"
    state.turnId = message.turnId
    if (event?.turnId === message.turnId) state.outcome = event.outcome
    return true
  })
}

// Construct only for an independently qualified route.
export class Dispatch {
  readonly journal: Journal
  readonly route: Transport
  readonly request: typeof fetch

  constructor(journal: Journal, route: Transport, request = fetch) {
    this.journal = journal
    this.route = route
    this.request = request
  }

  reserve(owner: Coordinator, num: number, revision: number) {
    return this.journal.transition(num, "Reserved worker", (m, all) => {
      this.journal.authorize(owner)
      if (m.revision !== revision || !matches(m.target, this.route)) throw Error("Stale plan or wrong route")
      if (blockers(m, all, "worker", false, true).length) throw Error("Launch blocked")
      apply(m, all, { kind: "reserve", role: "worker" })
      const a = m.attempts.at(-1)!
      a.dispatch = { expectedAgentId: randomUUID() }
      return a.id
    })
  }

  async reconcile(num: number, id: string, event?: Turn) {
    const expected = this.journal.transition(num, "Inspect worker", m => {
      const { a, state } = managed(m, id)
      if (!matches(a.target, this.route)) throw Error("Wrong route")
      if (!a.report && !state.outcome && a.creation !== "pending")
        return { agentId: state.expectedAgentId, revision: m.revision }
    })
    if (!expected) return false
    const worker = await this.route.inspect(expected.agentId).catch(() => null)
    return observe(this.journal, num, id, worker, event, expected.revision)
  }

  private async perform(owner: Coordinator, num: number, id: string, step: "create" | "send", versions: number[]) {
    const parents = this.journal.transition(num, "Check prerequisites", (m, all) => {
      this.journal.authorize(owner)
      const { a } = managed(m, id)
      if (!matches(a.target, this.route)) throw Error("Wrong route")
      return mergeParents(m, all).map(p => p.num)
    })
    const available = await this.route.available().catch(() => false)
    if (available) await Promise.all(parents.map(parent => refreshPullRequest(this.journal, parent, this.request)))
    if (step === "send" && available && !await this.reconcile(num, id)) return false
    const intent = this.journal.transition(num, "Recorded " + step + " intent for " + id, (m, all) => {
      this.journal.authorize(owner)
      const { a, state } = managed(m, id)
      if (!same(versions, decisionVersions(m, all))) return
      if (step === "create" && a.creation !== "pending") return
      if (step === "send" && (a.creation !== "bound" || state.messageId || state.waiting)) return
      if (!available || !matches(a.target, this.route)) {
        state.waiting = "Waiting for target or capacity"
        return
      }
      delete state.waiting
      if (blockers(m, all, a.role, false, true).length || m.checks.every(c => c.result === "passed")) return
      // Only the transaction that changes pending to uncertain may perform I/O.
      if (step === "create") a.creation = "uncertain"
      else {
        state.messageId = randomUUID()
        a.delivery = "uncertain"
      }
      return { agentId: state.expectedAgentId, task: a.target.task, messageId: state.messageId }
    })
    if (!intent) return false
    try {
      if (step === "create") return (await this.route.create(intent.agentId, id)) === intent.agentId
      await this.route.send(intent.agentId, intent.task, intent.messageId!)
    } catch {
      // The target may have completed the call. Only a read can resolve it.
      return false
    }
    this.journal.transition(num, "Prompt accepted for " + id, m => {
      managed(m, id).state.accepted = true
    })
    return true
  }

  async advance(owner: Coordinator, num: number, id: string, revision?: number) {
    const { phase, versions } = this.journal.transition(num, "Read attempt", (m, all) => {
      this.journal.authorize(owner)
      if (revision !== undefined && m.revision !== revision) throw Error("Stale attempt")
      const { a, state } = managed(m, id)
      if (!matches(a.target, this.route)) throw Error("Wrong route")
      return { phase: state.messageId ? "inspect" : a.creation, versions: decisionVersions(m, all) }
    })
    if (phase === "inspect") return this.reconcile(num, id)
    if (phase === "pending" && !await this.perform(owner, num, id, "create", versions)) return false
    if (phase !== "bound" && !await this.reconcile(num, id)) return false
    if (!await this.perform(owner, num, id, "send", versions)) return false
    return this.reconcile(num, id)
  }
}
