import { randomUUID } from "node:crypto"
import type { DatabaseSync } from "node:sqlite"
import { isDeepStrictEqual as same } from "node:util"
import { type z } from "zod"
import {
  address,
  coordinator,
  followup,
  intake,
  projectFields,
  record,
  update,
  type Coordinator,
  type Mission,
  type Plan,
  type Project,
} from "../shared/model.ts"
import { assertCurrent, transaction } from "./database.ts"
import { apply, validateGraph, view } from "./rules.ts"

type Header = Omit<Project, "missions" | "coordinator">
const json = JSON.stringify
const decode = (value: unknown) => JSON.parse(String(value))

export class Journal {
  protected readonly trial: boolean = false
  readonly db: DatabaseSync
  constructor(db: DatabaseSync) {
    this.db = db
    transaction(db, () => db.exec(`
      CREATE TABLE IF NOT EXISTS binding (singleton INTEGER PRIMARY KEY CHECK(singleton=1), body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS projects (num INTEGER PRIMARY KEY, body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS missions (num INTEGER PRIMARY KEY, project INTEGER NOT NULL REFERENCES projects(num), body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS activity (seq INTEGER PRIMARY KEY, project INTEGER NOT NULL REFERENCES projects(num),
        mission INTEGER REFERENCES missions(num), actor TEXT NOT NULL, request TEXT NOT NULL, summary TEXT NOT NULL,
        time TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
      CREATE TABLE IF NOT EXISTS operator_grants (
        digest TEXT PRIMARY KEY, mission INTEGER NOT NULL, snapshot TEXT NOT NULL, action TEXT NOT NULL, expires INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS receipts (actor TEXT, request TEXT, payload TEXT NOT NULL, result TEXT NOT NULL,
        PRIMARY KEY(actor,request));
    `))
  }

  owner(): Coordinator | null {
    assertCurrent(this.db)
    const row = this.db.prepare("SELECT body FROM binding").get()
    return row ? coordinator.parse(decode(row.body)) : null
  }

  authorize(actor: Coordinator) {
    if (!same(this.owner(), actor)) throw Error("Not the current coordinator")
  }

  // Local operator only. Invalidate sessions even when a previous agent returns.
  bind(to: z.infer<typeof address>, revision: number) {
    return transaction(this.db, () => {
      if ((this.owner()?.revision ?? 0) !== revision) throw Error("Stale ownership revision")
      const next = coordinator.parse({ ...address.parse(to), revision: revision + 1 })
      this.db.prepare("INSERT OR REPLACE INTO binding VALUES (1,?)").run(json(next))
      for (const project of this.headers()) {
        this.note(project, "operator", "bind-" + next.revision, "Coordinator changed to " + json(next))
      }
      return next
    })
  }

  private headers(): Header[] {
    return this.db
      .prepare("SELECT body FROM projects ORDER BY num")
      .all()
      .map((row) => decode(row.body))
  }

  protected header(num: number): Header {
    const row = this.db.prepare("SELECT body FROM projects WHERE num=?").get(num)
    if (!row) throw Error("Unknown project")
    return decode(row.body)
  }

  private missions(project: number): Mission[] {
    return this.db
      .prepare("SELECT body FROM missions WHERE project=? ORDER BY num")
      .all(project)
      .map((row) => record.parse(decode(row.body)))
  }

  private project(header: Header): Project {
    const missions = this.missions(header.num)
    return { ...header, coordinator: this.owner()!, missions: missions.map((m) => view(m, missions, this.trial)) }
  }

  dashboard(actor?: Coordinator) {
    return transaction(this.db, () => {
      if (actor) this.authorize(actor)
      return { projects: this.headers().map((h) => this.project(h)) }
    })
  }

  history(actor: Coordinator, project: number) {
    return transaction(this.db, () => {
      this.authorize(actor)
      return this.db.prepare("SELECT * FROM activity WHERE project=? ORDER BY seq").all(project)
    })
  }

  private write<T>(actor: Coordinator, key: string, operation: string, input: unknown, run: () => T): T {
    return this.commit(json(actor), key, operation, input, () => this.authorize(actor), run)
  }

  protected commit<T>(
    identity: string,
    key: string,
    operation: string,
    input: unknown,
    check: () => void,
    run: () => T,
  ): T {
    return transaction(this.db, () => {
      check()
      const payload = { operation, input }
      const receipt = this.db.prepare("SELECT * FROM receipts WHERE actor=? AND request=?").get(identity, key)
      if (receipt) {
        if (!same(decode(receipt.payload), payload)) throw Error("Request key conflict")
        return decode(receipt.result)
      }
      const result = run()
      this.db.prepare("INSERT INTO receipts VALUES (?,?,?,?)").run(identity, key, json(payload), json(result))
      return result
    })
  }

  protected note(
    p: Header,
    actor: string,
    key: string,
    summary: string,
    mission: number | null = null,
    ack?: number,
  ) {
    if (ack !== undefined) {
      if (ack > p.pending || ack < p.acknowledged) throw Error("Invalid acknowledgement generation")
      p.acknowledged = ack
    } else p.pending++
    p.revision++
    this.db.prepare("UPDATE projects SET body=? WHERE num=?").run(json(p), p.num)
    this.db
      .prepare("INSERT INTO activity(project,mission,actor,request,summary) VALUES (?,?,?,?,?)")
      .run(p.num, mission, actor, key, summary)
  }

  private insert(project: number, plan: Plan) {
    const num = Number(
      this.db.prepare("INSERT INTO missions(project,body) VALUES (?, '{}')").run(project).lastInsertRowid,
    )
    const m = record.parse({
      ...plan,
      num,
      project,
      id: randomUUID(),
      revision: 1,
      planRevision: 1,
      checks: plan.checks.map((c) => ({ ...c, result: "pending" })),
      tasks: [],
      milestones: [],
      blocker: null,
      attempts: [],
      evidence: [],
      decisions: [],
      observations: [],
    })
    this.db.prepare("UPDATE missions SET body=? WHERE num=?").run(json(m), num)
    return m
  }

  create(actor: Coordinator, raw: z.input<typeof intake>) {
    const data = intake.parse(raw)
    return this.write(actor, data.key, "create", data, () => {
      validateGraph(data.missions)
      const num = Number(this.db.prepare("INSERT INTO projects(body) VALUES ('{}')").run().lastInsertRowid)
      const { key, missions, ...fields } = data
      const p = {
        ...projectFields.parse(fields),
        id: randomUUID(),
        num,
        revision: 0,
        pending: 0,
        acknowledged: 0,
      }
      for (const plan of missions) this.insert(num, plan)
      this.note(p, json(actor), key, "Created project with " + missions.length + " missions")
      return this.project(p)
    })
  }

  add(actor: Coordinator, raw: z.input<typeof followup>) {
    const data = followup.parse(raw)
    return this.write(actor, data.key, "add", data, () => {
      const p = this.header(data.project)
      if (p.revision !== data.revision) throw Error("Stale project revision")
      const all = this.missions(p.num)
      validateGraph([...all, data.mission], data.mission)
      const m = this.insert(p.num, data.mission)
      this.note(p, json(actor), data.key, "Added " + m.title, m.num)
      return view(m, all, this.trial)
    })
  }

  // Server-only transitions. Read and check current state under the same lock as the write.
  transition<T>(num: number, action: string, run: (mission: Mission, all: Mission[]) => T, actor = "bridge"): T {
    return transaction(this.db, () => {
      const row = this.db.prepare("SELECT project FROM missions WHERE num=?").get(num)
      if (!row) throw Error("Unknown mission")
      const all = this.missions(Number(row.project))
      const m = all.find((m) => m.num === num)!
      const before = json(m)
      const result = run(m, all)
      if (before !== json(m)) {
        m.revision++
        this.db.prepare("UPDATE missions SET body=? WHERE num=?").run(json(record.parse(m)), num)
        this.note(this.header(m.project), actor, randomUUID(), action, num)
      }
      return result
    })
  }

  update(actor: Coordinator, raw: z.input<typeof update>) {
    const data = update.parse(raw)
    return this.write(actor, data.key, "update", data, () => {
      const row = this.db.prepare("SELECT project FROM missions WHERE num=?").get(data.num)
      if (!row) throw Error("Unknown mission")
      const p = this.header(Number(row.project))
      const all = this.missions(p.num)
      const m = all.find((m) => m.num === data.num)!
      if (m.revision !== data.revision) throw Error("Stale mission revision")
      const change = data.change
      const ack = change.kind === "ack" ? change.generation : undefined
      if (change.kind !== "ack") apply(m, all, change, this.trial)
      m.revision++
      this.db.prepare("UPDATE missions SET body=? WHERE num=?").run(json(record.parse(m)), m.num)
      this.note(p, json(actor), data.key, json(change), m.num, ack)
      return view(m, all, this.trial)
    })
  }
}
