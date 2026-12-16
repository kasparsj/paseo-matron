// Pure preparation for manual calls. Only Journal can accept a change.
import { createHash, randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { isDeepStrictEqual as same } from "node:util"

function requireValue(ok, message) {
  if (!ok) throw Error(message)
}

function text(value) {
  return typeof value === "string" && value.trim().length > 0
}

function address({ serverId, workspaceId, agentId }) {
  requireValue([serverId, workspaceId, agentId].every(text), "Incomplete conversation address")
  return { serverId, workspaceId, agentId }
}

function route({ owner, directory, snapshot }) {
  const { serverId, workspaceId, agentId } = address(owner)
  const local = directory.self.serverId === serverId
  if (!local) {
    const matches = directory.hosts.filter((h) => h.serverId === serverId)
    requireValue(matches.length === 1 && matches[0].enabled && matches[0].status === "online",
      "Missing, unavailable or ambiguous host")
  }
  requireValue(snapshot.id === agentId && snapshot.workspaceId === workspaceId &&
    !snapshot.archivedAt && !snapshot.background && !snapshot.internal && !snapshot.providerUnavailable &&
    ["idle", "running"].includes(snapshot.status), "Check the coordinator conversation with the operator")
  return local ? { agentId } : { serverId, agentId }
}

function intake({ owner, projects, total, request, preferences = [] }) {
  requireValue(projects.length === total && new Set(projects.map((p) => p.id)).size === total &&
    projects.every((p) => same(p.coordinator, owner)), "Read every project under the current binding")
  const { key, goal, instructions } = request
  const source = address(request.source)
  const returnTo = address(request.returnTo)
  requireValue(/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(key) && text(goal) && text(instructions),
    "Expected a stable request UUID, goal and instructions")
  requireValue(same(source, returnTo), "Return to the verified requesting conversation only")
  const prefix = "Matron request " + key + " "
  const digest = createHash("sha256").update(JSON.stringify([source, returnTo, goal, instructions])).digest("hex")
  const marker = prefix + digest + "\n"
  const matches = projects.filter((p) => p.instructions.startsWith(prefix))
  if (matches.length) {
    const [p] = matches
    requireValue(matches.length === 1 && p.instructions.startsWith(marker) &&
      same(p.source, source) && same(p.returnTo, returnTo), "Request conflict. Inspect the original intake")
    return { resume: p.num }
  }
  const lines = [marker + instructions]
  for (const pref of preferences) {
    requireValue(text(pref.text) && Object.keys(pref).every((k) => ["serverId", "workspaceId", "text"].includes(k)),
      "Invalid preference")
    if (!("serverId" in pref || "workspaceId" in pref)) lines.push("Journal default — " + pref.text)
    else {
      requireValue(text(pref.serverId) && text(pref.workspaceId), "Scope needs both serverId and workspaceId")
      if (pref.serverId === source.serverId && pref.workspaceId === source.workspaceId)
        lines.push("Source workspace default — " + pref.text)
    }
  }
  const saved = lines.join("\n")
  requireValue(saved.length <= 4000, "Shorten instructions without losing constraints")
  return { create: { key, goal, instructions: saved, source, returnTo } }
}

function intent({ owner, project, activity, num, kind, role = "worker" }) {
  requireValue(same(owner, project.coordinator) && activity.length === project.revision &&
    activity.every((a, i) => a.project === project.num && (!i || a.seq > activity[i - 1].seq)),
    "Refresh the project and its full history under the current binding")
  // Concurrent final replies must contend on the same mission revision.
  const m = kind === "final" ? project.missions[0] : project.missions.find((item) => item.num === num)
  requireValue(m, "Unknown mission")
  let to = project.returnTo
  let scope
  if (kind === "task") {
    const attempt = m.attempts.at(-1)
    requireValue(m.status === "active" && !m.reasons.length && attempt?.creation === "bound" &&
      attempt.delivery === "pending" && !attempt.dispatch && !attempt.report &&
      attempt.planRevision === m.planRevision && same(attempt.target, m.target),
      "Inspect the current manual attempt and blockers")
    to = address({ ...attempt.target, agentId: attempt.agentId })
    scope = attempt.id
  } else if (kind === "merge" || kind === "launch") {
    requireValue(kind === "merge" ? m.needsMergeDecision && m.checks.every((c) => c.result === "passed")
      : m.needsLaunchDecision, "No such decision pending")
    if (kind === "launch") {
      const last = m.attempts.findLast(a => a.report)
      const reviewDue = m.reviewRequired && last?.role === "worker"
      requireValue(role === (reviewDue ? "reviewer" : "worker"), "Check the pending launch role")
    }
    requireValue(!m.decisions.some((d) => d.source === "operator" && d.revision === m.planRevision &&
      d.scope.kind === kind && (kind === "merge" ? same(d.scope.pr, m.pr)
        : d.scope.role === role && same(d.scope.target, m.target))),
      "Inspect the existing decision with the operator")
    scope = m.id + "/" + m.planRevision + (kind === "launch" ? "/" + role : "")
  } else {
    requireValue(kind === "final", "Unknown send kind")
    scope = project.id
  }
  const prefix = "matron/" + kind + "/" + scope + "/"
  requireValue(!activity.some((a) => a.request.startsWith(prefix)), "Inspect previous send. Do not resend")
  const key = prefix + randomUUID()
  const next = "Check " + kind + " delivery before any retry. Reference " + key
  return { to: address(to), update: { num: m.num, revision: m.revision, key, change: { kind: "next", next } } }
}

export function prepare(input) {
  requireValue(Number.isSafeInteger(input.owner.revision) && input.owner.revision > 0, "Check ownership revision")
  address(input.owner)
  switch (input.action) {
    case "route": return route(input)
    case "intake": return intake(input)
    case "intent": return intent(input)
    default: throw Error("Expected route, intake or intent")
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(prepare(JSON.parse(readFileSync(0, "utf8")))))
}
