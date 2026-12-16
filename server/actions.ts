import { createHash, randomBytes } from "node:crypto"
import type { PluginHandlerContext } from "@getpaseo/plugin/server"
import { transaction } from "./database.ts"
import { decide, Dispatch } from "./dispatch.ts"
import type { Journal } from "./journal.ts"
import { localTransport } from "./local.ts"
import { approved } from "./rules.ts"

export function review(journal: Journal, num: number) {
  for (const project of journal.dashboard().projects) {
    const mission = project.missions.find(m => m.num === num)
    if (mission) {
      const { id, title, instructions, goal, coordinator } = project
      return { project: { id, title, goal, instructions }, coordinator, mission }
    }
  }
  throw Error("Unknown mission")
}

type Review = ReturnType<typeof review>
const answers = { approve: "approved", deny: "denied", revoke: "revoked" } as const
export type Action = "dispatch" | "resume" | "recover"

export function answer(
  journal: Journal, { mission: m, coordinator }: Review,
  action: keyof typeof answers, scope: "worker" | "reviewer" | "merge",
) {
  if (scope === "merge" && !m.pr) throw Error("No pull request")
  decide(journal, m.num, {
    missionId: m.id, revision: m.planRevision, answer: answers[action],
    scope: scope === "merge" ? { kind: "merge", pr: m.pr! } : { kind: "launch", role: scope, target: m.target },
  }, m.revision, coordinator)
}

const hash = (value: string) => createHash("sha256").update(value).digest("hex")
const grantDigest = (scope: string, token: string) => hash(scope + ":" + token)

// The operator owns the private Journal. Only the random bearer token travels
// over RPC. A caller cannot choose or change the action, target or revision.
export function grant(journal: Journal, reviewed: Review, action: Action) {
  const token = randomBytes(32).toString("hex")
  transaction(journal.db, scope => {
    journal.db.prepare("DELETE FROM operator_grants WHERE expires <= ?").run(Date.now())
    journal.db.prepare("INSERT INTO operator_grants VALUES (?,?,?,?,?)")
      .run(grantDigest(scope, token), reviewed.mission.num, hash(JSON.stringify(reviewed)), action, Date.now() + 30_000)
  })
  return token
}

export function forget(journal: Journal, token: string) {
  transaction(journal.db, scope =>
    journal.db.prepare("DELETE FROM operator_grants WHERE digest=?").run(grantDigest(scope, token)))
}

export async function execute(journal: Journal, paseo: PluginHandlerContext["paseo"], token: string) {
  const row = transaction(journal.db, scope =>
    journal.db.prepare("DELETE FROM operator_grants WHERE digest=? RETURNING *").get(grantDigest(scope, token)))
  if (!row || Number(row.expires) <= Date.now()) throw Error("Missing or expired operator grant")
  const reviewed = review(journal, Number(row.mission))
  if (hash(JSON.stringify(reviewed)) !== row.snapshot) throw Error("Stale operator review")
  const { mission: m, coordinator } = reviewed
  const { self } = await paseo.hosts.list()
  if (self.serverId !== coordinator.serverId || self.serverId !== m.target.serverId ||
      m.target.runtime !== "codex/gpt-6-luna") throw Error("Manual route only")
  if (row.action !== "recover" && !approved(m, "launch", false))
    throw Error("Launch blocked. Review worker approval.")
  const dispatch = new Dispatch(journal, localTransport(paseo, m.target))
  if (row.action === "dispatch") {
    const id = dispatch.reserve(coordinator, m.num, m.revision)
    await dispatch.advance(coordinator, m.num, id, m.revision + 1)
  } else {
    const attempt = m.attempts.at(-1)
    if (!attempt?.dispatch || attempt.role !== "worker") throw Error("No managed worker")
    if (row.action === "recover") await dispatch.reconcile(m.num, attempt.id)
    else if (row.action === "resume") await dispatch.advance(coordinator, m.num, attempt.id, m.revision)
    else throw Error("Unknown operator action")
  }
}
