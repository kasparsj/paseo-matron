import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { backend, directory } from "./backend.ts"

const sessions = new WeakMap<DatabaseSync, () => string>()

export function assertCurrent(db: DatabaseSync) {
  return sessions.get(db)?.() ?? "default"
}

export function standalone(home = process.env.PASEO_HOME, expected?: string) {
  const selected = backend(home)
  if (selected.mode !== "standalone" || (expected && expected !== selected.scope))
    throw Error("Standalone Journal unavailable. Check the Matron backend.")
  return selected.scope
}

export function openDatabase(home = process.env.PASEO_HOME, expected?: string) {
  const scope = standalone(home, expected)
  const dir = directory(home)
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(join(dir, "journal.sqlite"))
  db.exec("PRAGMA busy_timeout=3000")
  sessions.set(db, () => {
    const current = backend(home)
    if (current.mode !== "standalone" || scope !== current.scope)
      throw Error("Matron backend changed. Reopen this session.")
    return scope
  })
  return db
}

export function transaction<T>(db: DatabaseSync, run: (scope: string) => T): T {
  db.exec("BEGIN IMMEDIATE")
  try {
    const result = run(assertCurrent(db))
    db.exec("COMMIT")
    return result
  } catch (error) {
    db.exec("ROLLBACK")
    throw error
  }
}
