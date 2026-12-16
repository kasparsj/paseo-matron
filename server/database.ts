import { mkdirSync } from "node:fs"
import { isAbsolute, join } from "node:path"
import { DatabaseSync } from "node:sqlite"

export function openDatabase(home = process.env.PASEO_HOME) {
  if (!home || !isAbsolute(home)) throw new Error("Missing absolute PASEO_HOME")
  const dir = join(home, "paseo-matron")
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(join(dir, "journal.sqlite"))
  db.exec("PRAGMA busy_timeout=3000")
  return db
}

export function transaction<T>(db: DatabaseSync, run: () => T): T {
  db.exec("BEGIN IMMEDIATE")
  try {
    const result = run()
    db.exec("COMMIT")
    return result
  } catch (error) {
    db.exec("ROLLBACK")
    throw error
  }
}
