import { randomUUID } from "node:crypto"
import { isDeepStrictEqual as same } from "node:util"
import type { Attempt, Mission, Plan, Project, Update } from "../shared/model.ts"

export function validateGraph(plans: Plan[]) {
  const index = new Map(plans.map((p) => [p.key, p]))
  if (index.size !== plans.length) throw Error("Duplicate mission key")
  const visiting = new Set<string>()
  const visited = new Set<string>()
  function visit(m: Plan) {
    if (visited.has(m.key)) return
    if (visiting.has(m.key)) throw Error("Dependency cycle")
    visiting.add(m.key)
    if (new Set(m.checks.map((c) => c.key)).size !== m.checks.length) throw Error("Duplicate check")
    for (const dep of m.depends_on) {
      const parent = index.get(dep.outcome)
      if (
        !parent ||
        (dep.gate === "pr_merged" ? !parent.pr : !parent.checks.some((c) => c.key === dep.check))
      )
        throw Error("Invalid dependency on " + dep.outcome)
      visit(parent)
    }
    visiting.delete(m.key)
    visited.add(m.key)
  }
  plans.forEach(visit)
}

function approved(m: Mission, kind: "launch" | "merge", role: Attempt["role"] = "worker") {
  const d = m.decisions.findLast(
    (d) => d.scope.kind === kind && (d.scope.kind !== "launch" || d.scope.role === role),
  )
  if (!d || d.revision !== m.planRevision || d.answer !== "approved") return false
  return d.scope.kind === "launch" ? same(d.scope.target, m.target) : same(d.scope.pr, m.pr)
}

function merged(m: Mission) {
  const fact = m.observations.at(-1)
  return (
    !!m.pr &&
    approved(m, "merge") &&
    fact?.verified === true &&
    fact.state === "merged" &&
    !!fact.mergeCommit &&
    same(fact.pr, m.pr)
  )
}

function open(a: Attempt) {
  return !a.report && a.creation !== "failed" && a.delivery !== "failed"
}

function person(m: Mission, role: Attempt["role"]) {
  const a = m.attempts.findLast((a) => a.role === role && a.agentId)
  return a?.agentId
    ? { serverId: a.target.serverId, workspaceId: a.target.workspaceId, agentId: a.agentId }
    : null
}

function blockers(m: Mission, all: Mission[], role: Attempt["role"]) {
  const reasons = []
  if (m.blocker) reasons.push(m.blocker)
  if (!m.reachable) reasons.push("Target unavailable")
  if (m.launchRequired && !approved(m, "launch", role)) reasons.push("Launch approval required")
  for (const dep of m.depends_on) {
    const parent = all.find((p) => p.key === dep.outcome)!
    if (dep.gate === "pr_merged") {
      if (!merged(parent) || !parent.checks.every((c) => c.result === "passed"))
        reasons.push("Waiting for verified merge and checks on " + parent.title)
    } else if (!parent.checks.some((c) => c.key === dep.check && c.result === "passed")) {
      reasons.push("Waiting for " + parent.title + " / " + dep.check)
    }
  }
  return reasons
}

export function view(m: Mission, all: Mission[]): Project["missions"][number] {
  const current = m.attempts.find(open)
  const reasons = blockers(m, all, current?.role ?? "worker")
  if (current?.creation === "uncertain" || current?.delivery === "uncertain")
    reasons.push("Confirm uncertain delivery")
  const verified = m.checks.every((c) => c.result === "passed")
  const done = verified && [...m.tasks, ...m.milestones].every((t) => t.done)
  const awaitingCheck = m.attempts.some((a) => a.report) && !m.checks.some((c) => c.result === "failed")
  if (verified && m.pr && !merged(m)) {
    reasons.push(approved(m, "merge") ? "Waiting for a verified merge" : "Merge approval required")
  }
  return {
    ...m,
    owner: person(m, "worker"),
    reviewer: person(m, "reviewer"),
    reasons,
    needsMergeDecision: !!m.pr && !approved(m, "merge"),
    mergeVerified: merged(m),
    needsLaunchDecision: m.launchRequired && !approved(m, "launch", current?.role ?? "worker"),
    status: reasons.length
      ? "blocked"
      : current
        ? "active"
        : done
          ? "done"
          : awaitingCheck
            ? "active"
            : "ready",
  }
}

export function apply(m: Mission, all: Mission[], change: Update["change"]) {
  const current = m.attempts.find(open)
  const last = m.attempts.findLast((a) => a.report)
  switch (change.kind) {
    case "title":
      m.title = change.title
      break
    case "next":
      m.next = change.next
      break
    case "blocker":
      m.blocker = change.blocker
      break
    case "questions":
      m.questions = change.questions
      break
    case "reachability":
      m.reachable = change.reachable
      break
    case "task":
    case "milestone": {
      const items = change.kind === "task" ? m.tasks : m.milestones
      const item = items.find((t) => t.title === change.title)
      if (item) item.done = change.done
      else items.push({ title: change.title, done: change.done })
      break
    }
    case "evidence":
      m.evidence.push(change.evidence)
      break
    case "reserve": {
      if (current || blockers(m, all, change.role).length || m.checks.every((c) => c.result === "passed"))
        throw Error("Mission blocked, complete or already assigned")
      if (change.role === "reviewer" && last?.role !== "worker") throw Error("Need worker report")
      if (change.role === "worker" && last && !m.checks.some((c) => c.result === "failed"))
        throw Error("Verify the existing report first")
      if (change.role === "worker") {
        m.checks = m.checks.map(({ key, title }) => ({ key, title, result: "pending" }))
      }
      m.attempts.push({
        id: randomUUID(),
        role: change.role,
        target: m.target,
        planRevision: m.planRevision,
        creation: "pending",
        delivery: "pending",
      })
      break
    }
    case "bind":
    case "receipt":
    case "uncertain":
    case "failed":
    case "report": {
      if (!current || current.id !== change.id) throw Error("No matching active attempt")
      if (change.kind === "bind") {
        if (
          current.agentId ||
          m.attempts.some((a) => a.role !== current.role && a.agentId === change.agentId)
        )
          throw Error("Already bound or reviewer is not independent")
        current.agentId = change.agentId
        current.creation = "bound"
      } else if (change.kind === "report") {
        if (current.delivery !== "received") throw Error("Missing task receipt")
        current.report = change.evidence
        m.evidence.push(change.evidence)
      } else if (current.delivery === "received") {
        throw Error("Task already received")
      } else if (change.kind === "receipt") {
        if (!current.agentId || blockers(m, all, current.role).length)
          throw Error("Unbound or blocked attempt")
        current.delivery = "received"
      } else if (current.agentId) current.delivery = change.kind
      else current.creation = change.kind
      break
    }
    case "check": {
      const check = m.checks.find((c) => c.key === change.check)
      if (
        !check ||
        current ||
        !last ||
        last.id !== change.id ||
        (m.reviewRequired && last.role !== "reviewer")
      )
        throw Error("Need a current report and required independent review")
      if (check.result === "failed" && change.result === "passed") throw Error("Rework required")
      check.result = change.result
      check.attemptId = change.id
      m.evidence.push(change.evidence)
      break
    }
    case "ack":
      throw Error("Acknowledge on the project")
  }
}
