import { createHash } from "node:crypto"
import { lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { isAbsolute, join } from "node:path"
import { z } from "zod"

export function directory(home = process.env.PASEO_HOME) {
  if (!home || !isAbsolute(home)) throw Error("Missing absolute PASEO_HOME")
  return join(home, "paseo-matron")
}

function privatePath(path: string, file = false) {
  const stat = lstatSync(path)
  if (stat.uid !== process.getuid?.() || stat.mode & 0o077 || !(file ? stat.isFile() : stat.isDirectory()))
    throw Error("Use a private daemon home owned by the operator")
}

export function privateDirectory(home: string) {
  const dir = directory(home)
  privatePath(home)
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  privatePath(dir)
  return dir
}

export function origin(endpoint: string) {
  let url
  try { url = new URL(endpoint) } catch { throw Error("Invalid Journal origin") }
  if ((url.protocol !== "https:" && !(url.protocol === "http:" && url.hostname === "127.0.0.1")) ||
      (endpoint !== url.origin && endpoint !== url.origin + "/"))
    throw Error("Use a canonical HTTPS origin or an HTTP fixture on 127.0.0.1")
  return url.origin
}

const selection = z.discriminatedUnion("mode", [
  z.strictObject({ mode: z.literal("standalone"), scope: z.uuid() }),
  z.strictObject({
    mode: z.literal("connected"), scope: z.uuid(), endpoint: z.string(), account: z.string().min(1),
    accountId: z.int().positive(), deviceId: z.int().positive(), token: z.string().regex(/^[a-f0-9]{64}$/),
    binding: z.string(),
  }),
])
export type Backend = z.infer<typeof selection>
export type Connection = Extract<Backend, { mode: "connected" }>

// Detect an accidental endpoint, device or credential substitution before sending a bearer.
// The operator account and its filesystem are trusted.
export function binding(c: Omit<Connection, "binding">) {
  return createHash("sha256").update(JSON.stringify([
    c.scope, c.endpoint, c.accountId, c.account, c.deviceId, c.token,
  ])).digest("hex")
}

export function backend(home = process.env.PASEO_HOME): Backend {
  const root = join(directory(home), "backend")
  if (!lstatSync(root, { throwIfNoEntry: false })) return { mode: "standalone", scope: "default" }
  try {
    privateDirectory(home!)
    privatePath(root)
    const path = join(root, "current.json")
    privatePath(path, true)
    const value = selection.parse(JSON.parse(readFileSync(path, "utf8")))
    if (value.mode === "connected" && (origin(value.endpoint) !== value.endpoint || binding(value) !== value.binding))
      throw Error()
    return value
  } catch {
    throw Error("Invalid Matron backend configuration. Check the operator home.")
  }
}

export function select(home: string, expected: string, next: Backend) {
  const dir = privateDirectory(home)
  const lock = join(dir, "switch.lock")
  mkdirSync(lock, { mode: 0o700 })
  let moved = false
  try {
    if (backend(home).scope !== expected) throw Error("Matron backend changed")
    const temp = join(lock, "current.json")
    writeFileSync(temp, JSON.stringify(selection.parse(next)), { mode: 0o600, flag: "wx" })
    const root = join(dir, "backend")
    if (expected === "default") {
      renameSync(lock, root)
      moved = true
    } else renameSync(temp, join(root, "current.json"))
  } finally {
    if (!moved) rmSync(lock, { recursive: true, force: true })
  }
}
