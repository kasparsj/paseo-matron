import { randomUUID } from "node:crypto"
import { setTimeout as delay } from "node:timers/promises"
import { z } from "zod"
import { missionId, nativeView, projectId, projectRead, type NativeView, type Source } from "../shared/native.ts"
import { backend, binding, origin, privateDirectory, select, type Connection } from "./backend.ts"
import { assertCurrent, openDatabase, transaction } from "./database.ts"
import { Journal } from "./journal.ts"
import { open } from "./rules.ts"
import { record } from "../shared/model.ts"

function source({ endpoint, account, accountId, deviceId }: Source): Source {
  return { endpoint, account, accountId, deviceId }
}

function pending(db: Journal["db"]) {
  return db.prepare("SELECT body FROM missions").all().flatMap(row => {
    const mission = record.parse(JSON.parse(String(row.body)))
    return mission.attempts.filter(open).map(({ id, creation, delivery }) => ({
      mission: mission.num, id, creation, delivery,
    }))
  })
}

export function status(home: string) {
  privateDirectory(home)
  const current = backend(home)
  if (current.mode === "connected") return { mode: current.mode, scope: current.scope, source: source(current) }
  const db = openDatabase(home, current.scope)
  try {
    new Journal(db)
    return { ...current, pending: transaction(db, () => pending(db)) }
  } finally {
    db.close()
  }
}

async function request(endpoint: string, path: string, init: RequestInit) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 10000)
  try {
    let response
    try {
      response = await fetch(endpoint + path, { ...init, redirect: "error", signal: controller.signal })
    } catch {
      throw Error("Journal unavailable")
    }
    if (response.status === 401 || response.status === 403) throw Error("Journal access denied")
    if (response.status === 404) throw Error(path === "/pair/claim" ? "Pairing expired" : "Record unavailable")
    if (response.status !== 200) throw Error("Journal request failed")
    try {
      return await response.json() as unknown
    } catch {
      throw Error("Invalid Journal response")
    }
  } finally {
    clearTimeout(timer)
  }
}

function pair(endpoint: string, path: "/pair/start" | "/pair/claim", body: object) {
  return request(endpoint, path, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  })
}

function get(c: Pick<Connection, "endpoint" | "token">, path: string) {
  return request(c.endpoint, path, {
    method: "GET", headers: { authorization: "Bearer " + c.token, "cache-control": "no-cache, no-store" },
  })
}

export async function identity(c: Pick<Connection, "endpoint" | "token" | "account">) {
  const me = z.object({ user: z.object({ id: z.int().positive(), name: z.string().min(1) }) })
    .safeParse(await get(c, "/me"))
  if (!me.success || me.data.user.name !== c.account) throw Error("Journal account mismatch")
  return me.data.user.id
}

const secret = z.string().regex(/^[a-f0-9]{64}$/)
const start = z.object({
  pair_code: z.string().regex(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/), poll_token: secret, expires_in: z.int().positive(),
})
const claim = z.discriminatedUnion("status", [
  z.object({ status: z.literal("pending") }),
  z.object({ status: z.literal("approved"), token: secret, device_id: z.int().positive() }),
])

export async function startPair(endpoint: string) {
  const result = start.safeParse(await pair(endpoint, "/pair/start", {}))
  if (!result.success) throw Error("Invalid pairing response")
  return result.data
}

export async function claimPair(endpoint: string, poll_token: string) {
  const reply = claim.safeParse(await pair(endpoint, "/pair/claim", { poll_token }))
  if (!reply.success) throw Error("Invalid pairing response")
  return reply.data
}

export async function connect(
  home: string, endpoint: string, account: string,
  approve: (code: string) => Promise<void>, confirm: (verified: Source) => Promise<boolean>,
) {
  endpoint = origin(endpoint)
  const before = status(home)
  if (before.mode !== "standalone" || !account) throw Error("Select standalone first and specify the account")
  if (before.pending.length) throw Error("Resolve pending attempts before switching")
  const { pair_code, poll_token, expires_in } = await startPair(endpoint)
  const expires = Date.now() + expires_in * 1000
  await approve(pair_code)
  while (Date.now() < expires) {
    const reply = await claimPair(endpoint, poll_token)
    if (reply.status === "pending") {
      await delay(2000)
      continue
    }
    const { token, device_id: deviceId } = reply
    const accountId = await identity({ endpoint, account, token })
    const verified = { endpoint, account, accountId, deviceId }
    if (!await confirm({ ...verified })) throw Error("Canceled")
    await commitConnection(home, before.scope, verified, token)
    return verified
  }
  throw Error("Pairing expired")
}

export async function commitConnection(home: string, expected: string, verified: Source, token: string,
  valid: () => boolean = () => true) {
  if (await identity({ ...verified, token }) !== verified.accountId) throw Error("Journal account mismatch")
  if (!valid()) throw Error("Confirmation expired")
  const next = { ...verified, mode: "connected" as const, scope: randomUUID(), token }
  const db = openDatabase(home, expected)
  try {
    // Exclude writers until the rename invalidates the old scope and its grants.
    // There are no SQL changes. Closing releases the lock without a second commit.
    db.exec("BEGIN IMMEDIATE")
    assertCurrent(db)
    if (pending(db).length) throw Error("Resolve pending attempts before switching")
    if (!valid()) throw Error("Confirmation expired")
    select(home, expected, { ...next, binding: binding(next) })
  } finally {
    db.close()
  }
  return next.scope
}

export function switchStandalone(home: string, expected?: string) {
  const current = backend(home)
  if (current.mode !== "connected" || (expected && current.scope !== expected)) throw Error("Expected connected backend")
  const scope = randomUUID()
  select(home, current.scope, { mode: "standalone", scope })
  return scope
}

export async function readConnected(home: string, kind: NativeView["kind"], id?: string) {
  const c = backend(home)
  if (c.mode !== "connected") throw Error("Select connected mode first")
  return readDevice(home, c, kind, id)
}

export async function readDevice(home: string, c: Source & { token: string, scope: string },
  kind: NativeView["kind"], id?: string, valid: (selected: Connection) => boolean = () => true) {
  let path
  if (kind === "projects" && id === undefined) path = "/projects"
  else if (kind === "project" && projectId.safeParse(id).success) path = "/projects/" + id
  else if (kind === "mission" && missionId.safeParse(id).success) path = "/missions/" + id
  else throw Error("Expected projects, project pj_ID or mission ms_ID")
  const current = () => {
    const selected = backend(home)
    if (selected.mode !== "connected" || selected.scope !== c.scope || !valid(selected))
      throw Error("Matron backend changed")
  }
  if (await identity(c) !== c.accountId) throw Error("Journal account mismatch")
  current()
  const data = await get(c, path)
  current()
  // The tracker may have authorized this response before a device revocation.
  if (await identity(c) !== c.accountId) throw Error("Journal account mismatch")
  current()
  try {
    return nativeView.parse({
      source: source(c), scope: c.scope, refreshedAt: new Date().toISOString(),
      ...projectRead(kind, id, data, c.accountId),
    })
  } catch {
    throw Error("Unexpected Journal record")
  }
}
