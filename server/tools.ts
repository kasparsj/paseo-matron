import { defineAgentTool, type PluginSessionOpenRequest } from "@getpaseo/plugin/server"
import { z } from "zod"
import {
  followup,
  intake,
  num,
  update,
  missionView,
  type Coordinator,
  type Project,
} from "../shared/model.ts"
import type { Journal } from "./journal.ts"
import { createProjectsHandlers } from "./bridge/lib/projects-tools.js"
import { createMissionsHandlers } from "./bridge/lib/missions-tools.js"
import { projectLine } from "./bridge/lib/projects-format.js"
import { missionLine } from "./bridge/lib/missions-format.js"

const page = z.strictObject({ num: num.optional(), offset: z.int().nonnegative().optional() })
const ok = (data: object, status = 200) => ({ status, data })

// Scope Bridge's single-session lookup to this authenticated call. Only map the
// operations with matching contracts. No Matron session or message is created.
function adapter(journal: Journal, owner: Coordinator) {
  const roomId = owner.agentId
  const caller = { roomId }
  const session = {
    sessions: new Map([[roomId, { roomId, coordinator: true }]]),
    journalConvoIdFor: () => roomId,
  }
  const projects = () => journal.dashboard(owner).projects
  function project(num: number) {
    const p = projects().find((p) => p.num === num)
    if (!p) throw Error("Unknown project")
    return p
  }
  function missions() {
    return projects().flatMap((p) => p.missions)
  }
  const readMission = (id: number | string) => {
    const mission = missions().find((m) => m.num === id || m.id === id)
    if (!mission) throw Error("Unknown mission")
    return ok({ mission, conversations: [] })
  }
  function projectHandlers(input?: z.output<typeof intake>) {
    return createProjectsHandlers({
      ...session,
      missionsClient: undefined,
      resolveMission: undefined,
      client: {
        list: () => ok({ projects: projects() }),
        get: (num: number) => ok({ project: project(num) }),
        create: (body: { title: string }, options: { idemKey: string }) =>
          ok({ project: journal.create(owner, { ...input!, title: body.title, key: options.idemKey }) }, 201),
      },
    })
  }
  function missionHandlers(add?: z.output<typeof followup>, edit?: z.output<typeof update>) {
    return createMissionsHandlers({
      ...session,
      client: {
        list: () => ok({ missions: missions() }),
        get: readMission,
        create: (body: { title: string; project: number; attach: boolean }, options: { idemKey: string }) => {
          if (body.attach || !add) throw Error("Expected an unattached mission")
          const mission = journal.add(owner, {
            ...add,
            project: body.project,
            key: options.idemKey,
            mission: { ...add.mission, title: body.title },
          })
          return ok(
            { mission: { ...mission, project_id: project(body.project).id, project_num: body.project } },
            201,
          )
        },
        update: (num: number, patch: { title: string }) =>
          ok({
            mission: journal.update(owner, { ...edit!, num, change: { kind: "title", title: patch.title } }),
          }),
      },
    })
  }
  function unpack(result: { status: number; body: unknown }) {
    if (result.status >= 400) throw Error("Bridge rejected the request")
    return result.body as {
      project: Project
      mission: Project["missions"][number]
      projects: Project[]
      missions: Project["missions"]
      total: number
    }
  }
  return {
    async project_create(input: z.output<typeof intake>) {
      if (input.missions.length) return { project: journal.create(owner, input) }
      const { project } = unpack(
        await projectHandlers(input).create({ ...caller, title: input.title, idem_key: input.key }),
      )
      return { project }
    },
    async project_list(input: z.output<typeof page>) {
      if (input.num) {
        const { project } = unpack(await projectHandlers().get({ ...caller, num: input.num }))
        return {
          project,
          summary: projectLine({ ...project, missions: undefined }),
          activity: journal.history(owner, input.num),
        }
      }
      const { projects, total } = unpack(await projectHandlers().list({ ...caller, offset: input.offset }))
      return { projects, total }
    },
    async mission_create(input: z.output<typeof followup>) {
      const { mission } = unpack(
        await missionHandlers(input).create({
          ...caller,
          title: input.mission.title,
          project: input.project,
          idem_key: input.key,
        }),
      )
      return { mission: missionView.strip().parse(mission) }
    },
    async mission_get(input: { num: number }) {
      const { mission } = unpack(await missionHandlers().get({ ...caller, num: input.num }))
      const conversations = new Set(mission.attempts.map((a) => a.agentId).filter(Boolean))
      const summary = missionLine({
        id: mission.id,
        num: mission.num,
        title: mission.title,
        state: mission.status,
        project_num: mission.project,
        conversations: conversations.size,
        milestones: mission.milestones.length,
        open_items: mission.questions.length + mission.tasks.filter((t) => !t.done).length,
        needs_you: mission.questions.length,
      })
      return { mission, summary }
    },
    async mission_list() {
      const { missions } = unpack(await missionHandlers().list(caller))
      return { missions }
    },
    async mission_update(input: z.output<typeof update>) {
      if (input.change.kind !== "title") return { mission: journal.update(owner, input) }
      const { mission } = unpack(
        await missionHandlers(undefined, input).update({
          ...caller,
          mission: input.num,
          title: input.change.title,
        }),
      )
      return { mission }
    },
  }
}

export function toolsFor(journal: Journal, request: PluginSessionOpenRequest) {
  if (request.purpose !== "interactive" || request.background) return []
  const owner = journal.owner()
  if (!owner || owner.agentId !== request.agentId || owner.workspaceId !== request.workspaceId) return []
  const api = adapter(journal, owner)
  const tool = <S extends z.ZodType>(
    name: string,
    description: string,
    input: S,
    run: (value: z.output<S>) => Promise<object>,
  ) => {
    return defineAgentTool({
      name,
      description,
      input,
      async execute(value, { agent }) {
        if (agent.background || agent.id !== owner.agentId || agent.workspaceId !== owner.workspaceId)
          throw Error("Wrong coordinator context")
        journal.authorize(owner)
        const structuredContent = await run(value)
        journal.authorize(owner)
        return { structuredContent }
      },
    })
  }
  return [
    tool(
      "project_create",
      "Save a goal and all initial missions atomically. Use a unique request key and retry unchanged.",
      intake,
      api.project_create,
    ),
    tool(
      "project_list",
      "Recover projects and missions. Supply num for one project with ordered history or offset for the next page.",
      page,
      api.project_list,
    ),
    tool(
      "mission_create",
      "Add a follow-up to the current project revision using a unique request key.",
      followup,
      api.mission_create,
    ),
    tool(
      "mission_get",
      "Read a mission by number, including checks, owners, decisions and evidence.",
      z.strictObject({ num }),
      api.mission_get,
    ),
    tool(
      "mission_list",
      "Read all projects' missions with current blockers and next steps.",
      z.strictObject({}),
      api.mission_list,
    ),
    tool(
      "mission_update",
      "Record a manual change with the current mission revision and a unique request key. Reserve before contact, bind, record receipt, then report and verify. No dispatch or consent.",
      update,
      api.mission_update,
    ),
  ]
}
