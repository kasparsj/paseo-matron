import { z } from "zod"

export const text = z.string().trim().min(1).max(4000)
export const num = z.int().positive()
export const title = text.max(200)
const key = z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/)
const destination = z.strictObject({ serverId: title, workspaceId: title })
export const address = destination.extend({ agentId: title })
export const coordinator = address.extend({ revision: num })
export const target = destination.extend({ runtime: title, task: text })
const commit = z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/)
export const pullRequest = z.strictObject({ repository: title, number: num, head: commit, base: title })
const check = z.strictObject({ key, title })
const dependency = z.discriminatedUnion("gate", [
  z.strictObject({ outcome: key, gate: z.literal("task_done"), check: key }),
  z.strictObject({ outcome: key, gate: z.literal("pr_merged") }),
])
export const plan = z.strictObject({
  key,
  title,
  reachable: z.boolean(),
  checks: z.array(check).min(1).max(24),
  next: text,
  target,
  depends_on: z.array(dependency).max(24).default([]),
  questions: z.array(text).default([]),
  reviewRequired: z.boolean().default(false),
  launchRequired: z.boolean().default(false),
  pr: pullRequest.optional(),
})
export const projectFields = z.strictObject({
  title,
  goal: text,
  instructions: text,
  source: address,
  returnTo: address,
})
export const intake = projectFields.extend({ key: title, missions: z.array(plan).max(24) })
export const followup = z.strictObject({ project: num, revision: num, key: title, mission: plan })
const role = z.enum(["worker", "reviewer"])
const evidence = z.strictObject({ summary: text, link: z.url({ protocol: /^https?$/ }) })
export const attempt = z.strictObject({
  id: title,
  role,
  planRevision: num,
  target,
  agentId: title.optional(),
  creation: z.enum(["pending", "bound", "uncertain", "failed"]),
  delivery: z.enum(["pending", "received", "uncertain", "failed"]),
  report: evidence.optional(),
  dispatch: z.strictObject({
    expectedAgentId: z.uuid(),
    messageId: z.uuid().optional(),
    accepted: z.boolean().optional(),
    turnId: title.optional(),
    outcome: z.enum(["completed", "failed", "canceled"]).optional(),
    waiting: title.optional(),
  }).optional(),
})
const result = z.enum(["passed", "failed"])
export const decision = z.strictObject({
  scope: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("launch"), target, role }),
    z.strictObject({ kind: z.literal("merge"), pr: pullRequest }),
  ]),
  revision: num,
  source: z.enum(["fixture", "operator"]),
  answer: z.enum(["approved", "denied", "revoked"]),
  time: text,
})
export const observation = z.strictObject({
  pr: pullRequest,
  state: z.enum(["open", "closed", "merged", "unknown"]),
  verified: z.boolean(),
  mergeCommit: commit.optional(),
  time: text,
  source: z.enum(["fixture", "github"]),
})
export const update = z.strictObject({
  num,
  revision: num,
  key: title,
  change: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("title"), title }),
    z.strictObject({ kind: z.literal("next"), next: text }),
    z.strictObject({ kind: z.literal("blocker"), blocker: text.nullable() }),
    z.strictObject({ kind: z.literal("questions"), questions: z.array(text) }),
    z.strictObject({ kind: z.literal("task"), title, done: z.boolean() }),
    z.strictObject({ kind: z.literal("milestone"), title, done: z.boolean() }),
    z.strictObject({ kind: z.literal("evidence"), evidence }),
    z.strictObject({ kind: z.literal("reachability"), reachable: z.boolean() }),
    z.strictObject({ kind: z.literal("reserve"), role }),
    z.strictObject({ kind: z.literal("bind"), id: title, agentId: title }),
    z.strictObject({ kind: z.literal("receipt"), id: title }),
    z.strictObject({ kind: z.literal("uncertain"), id: title }),
    z.strictObject({ kind: z.literal("failed"), id: title }),
    z.strictObject({ kind: z.literal("report"), id: title, evidence }),
    z.strictObject({ kind: z.literal("check"), check: key, result, id: title, evidence }),
    z.strictObject({ kind: z.literal("ack"), generation: num }),
  ]),
})
const progress = z.array(z.strictObject({ title, done: z.boolean() }))
export const record = plan.extend({
  num,
  id: title,
  project: num,
  revision: num,
  planRevision: num,
  checks: z.array(
    check.extend({ result: z.enum(["pending", "passed", "failed"]), attemptId: title.optional() }),
  ),
  tasks: progress,
  milestones: progress,
  blocker: text.nullable(),
  attempts: z.array(attempt),
  evidence: z.array(evidence),
  decisions: z.array(decision),
  observations: z.array(observation),
  checkingPr: z.uuid().optional(),
})
export const missionView = record.extend({
  status: z.enum(["ready", "active", "blocked", "done"]),
  reasons: z.array(text),
  owner: address.nullable(),
  reviewer: address.nullable(),
  mergeVerified: z.boolean(),
  needsMergeDecision: z.boolean(),
  needsLaunchDecision: z.boolean(),
})
export const projectView = projectFields.extend({
  num,
  id: title,
  coordinator,
  revision: num,
  pending: num,
  acknowledged: z.int().nonnegative(),
  missions: z.array(missionView),
})
export const dashboard = z.strictObject({ projects: z.array(projectView) })
export type Coordinator = z.infer<typeof coordinator>
export type Plan = z.infer<typeof plan>
export type Mission = z.infer<typeof record>
export type Project = z.infer<typeof projectView>
export type Attempt = z.infer<typeof attempt>
export type Update = z.infer<typeof update>
