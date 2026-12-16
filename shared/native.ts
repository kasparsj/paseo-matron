import { z } from "zod"

const num = z.int().positive()
export const source = z.strictObject({
  endpoint: z.string(), account: z.string().min(1), accountId: num, deviceId: num,
})
export type Source = z.infer<typeof source>
export const projectId = z.string().regex(/^pj_[a-f0-9]{16}$/)
export const missionId = z.string().regex(/^ms_[a-f0-9]{16}$/)
const fields = { num, title: z.string(), state: z.enum(["open", "closed"]), status: z.string().nullable() }
const project = z.strictObject({ ...fields, id: projectId })
const mission = z.strictObject({ ...fields, id: missionId, project_id: projectId.nullable() })
const question = z.strictObject({
  id: z.string().regex(/^it_[a-f0-9]{16}$/), num, title: z.string(), mission_id: missionId,
})
const milestone = z.strictObject({
  id: z.string().regex(/^ml_[a-f0-9]{16}$/), num, title: z.string(), mission_id: missionId, kind: z.string(),
})
const detail = {
  questions: z.array(question).nullable(),
  milestones: z.array(milestone).nullable(),
}
const stamp = { source, scope: z.uuid(), refreshedAt: z.iso.datetime() }
export const nativeView = z.discriminatedUnion("kind", [
  z.strictObject({ ...stamp, kind: z.literal("projects"), projects: z.array(project) }),
  z.strictObject({
    ...stamp, kind: z.literal("project"), project, mergedFrom: z.strictObject({ id: projectId, num }).nullable(),
    missions: z.array(mission), ...detail,
  }),
  z.strictObject({
    ...stamp, kind: z.literal("mission"), mission, ...detail,
    conversations: z.array(z.strictObject({ id: z.string(), title: z.string().nullable() })).nullable(),
  }),
])
export type NativeView = z.infer<typeof nativeView>

// Project only the caller's own native records. Ignore optional extensions and never
// interpret them as local decisions, checks or launch instructions.
export function projectRead(kind: NativeView["kind"], id: string | undefined, data: unknown, accountId: number) {
  const owned = { user_id: z.literal(accountId) }
  const ownProject = z.object({ ...project.shape, ...owned }).transform(({ user_id, ...row }) => row)
  const ownMission = z.object({ ...mission.shape, ...owned }).transform(({ user_id, ...row }) => row)
  const items = z.array(z.object({
    id: z.string(), num, title: z.string(), mission_id: missionId.optional(),
    kind: z.string(), state: z.string(), awaiting: z.string().nullable(),
  })).nullish()
  const milestones = z.array(milestone.strip()).nullish()
  const questions = (rows: z.infer<typeof items>, parent?: string) => rows?.filter(
    q => q.kind === "question" && q.state === "open" && q.awaiting === "user",
  ).map(q => question.parse({ id: q.id, num: q.num, title: q.title, mission_id: parent ?? q.mission_id })) ?? null
  if (kind === "projects") return { kind, projects: z.object({ projects: z.array(ownProject) }).parse(data).projects }
  if (kind === "project") {
    const row = z.object({
      project: ownProject, missions: z.array(ownMission), needs_you: items, recent_milestones: milestones,
      merged_from: z.object({ id: projectId, num }).optional(),
    }).parse(data)
    const visible = new Set(row.missions.map(m => m.id))
    if ((row.merged_from?.id ?? row.project.id) !== id || row.missions.some(m => m.project_id !== row.project.id)
        || row.needs_you?.some(q => !q.mission_id || !visible.has(q.mission_id))
        || row.recent_milestones?.some(m => !visible.has(m.mission_id)))
      throw Error("Unexpected project")
    return {
      kind, project: row.project, mergedFrom: row.merged_from ?? null, missions: row.missions,
      questions: questions(row.needs_you), milestones: row.recent_milestones ?? null,
    }
  }
  const row = z.object({
    mission: ownMission, items, milestones,
    conversations: z.array(z.object({ id: z.string(), title: z.string().nullable() })).nullish(),
  }).parse(data)
  if (row.mission.id !== id || row.milestones?.some(m => m.mission_id !== id)
      || row.items?.some(q => q.mission_id !== undefined && q.mission_id !== id)) throw Error("Unexpected mission")
  return {
    kind, mission: row.mission, questions: questions(row.items, row.mission.id),
    milestones: row.milestones ?? null, conversations: row.conversations ?? null,
  }
}
