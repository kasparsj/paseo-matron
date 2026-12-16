// Local CLI only. Keep imports of the standalone SDK out of the plugin bundle.
import { randomBytes, randomUUID } from "node:crypto"
import { readFileSync, statSync } from "node:fs"
import { isAbsolute, join } from "node:path"
import { createInterface } from "node:readline/promises"
import { createHostClient } from "@getpaseo/client/node"
import { z } from "zod"
import { operatorRpc } from "../shared/dashboard.ts"
import { answer, forget, grant, review, type Action } from "./actions.ts"
import { openDatabase, standalone } from "./database.ts"
import { refreshPullRequest } from "./dispatch.ts"
import { Journal } from "./journal.ts"

const [home, number, command, scope, ...rest] = process.argv.slice(2)
const num = Number(number)
const decision = z.enum(["approve", "deny", "revoke"]).safeParse(command)
const action = z.enum(["dispatch", "resume", "recover"]).safeParse(command)
const role = z.enum(["worker", "reviewer", "merge"]).safeParse(scope)
if (!home || !isAbsolute(home) || !Number.isSafeInteger(num) || num < 1 || rest.length ||
    (decision.success ? !role.success : scope !== undefined || (!action.success && !["review", "recheck"].includes(command))))
  throw Error("Usage: operator.ts HOME NUM review|recheck|dispatch|resume|recover OR approve|deny|revoke worker|reviewer|merge")

const file = (name: string) => readFileSync(join(home, name), "utf8").trim()
for (const path of [home, join(home, "paseo-matron")]) {
  const dir = statSync(path)
  if (dir.uid !== process.getuid?.() || !dir.isDirectory() || (dir.mode & 0o077))
    throw Error("Use a private daemon home owned by the operator")
}
const generation = standalone(home)
const serverId = file("server-id")
const journal = new Journal(openDatabase(home, generation))
type Review = ReturnType<typeof review>

// Escape terminal controls and direction overrides in agent-written text.
function show(snapshot: Review) {
  console.log(JSON.stringify(snapshot, null, 2).replace(/[\u007f-\uffff]/g,
    c => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0")))
}

async function confirm() {
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw Error("Use a trusted local operator terminal")
  const prompt = [command, scope, randomBytes(4).toString("hex")].filter(Boolean).join(" ")
  const terminal = createInterface({ input: process.stdin, output: process.stdout })
  try {
    if (await terminal.question('Type "' + prompt + '" to confirm: ') !== prompt) throw Error("Canceled")
  } finally {
    terminal.close()
  }
}

async function invoke(snapshot: Review, action: Action) {
  standalone(home, generation)
  if (process.platform !== "linux" || !/^ID=ubuntu$/m.test(readFileSync("/etc/os-release", "utf8")))
    throw Error("Manual route only")
  const { listen } = JSON.parse(file("paseo.pid"))
  if (typeof listen !== "string" || !(isAbsolute(listen) || /^127\.0\.0\.1:\d+$/.test(listen)))
    throw Error("Expected a local socket or explicit loopback address")
  const client = createHostClient(listen, {
    clientId: randomUUID(), clientType: "cli", reconnect: { enabled: false },
    localCredential: () => file("local-credential"),
  })
  try {
    await client.connect()
    const info = client.getLastServerInfoMessage()
    if (info?.serverId !== serverId || info.version !== "0.19.2") throw Error("Unverified daemon or version")
    const token = grant(journal, snapshot, action)
    try {
      await client.invokePluginRpc("paseo-matron", operatorRpc.name, { token })
    } finally {
      forget(journal, token)
    }
  } finally {
    await client.close()
  }
}

try {
  const snapshot = review(journal, num)
  if (snapshot.coordinator.serverId !== serverId) throw Error("Wrong daemon home")
  show(snapshot)
  if (command === "recheck") await refreshPullRequest(journal, num)
  else if (decision.success && role.success) {
    await confirm()
    answer(journal, snapshot, decision.data, role.data)
  } else if (action.success) {
    if (action.data !== "recover") {
      console.log("May create a local Codex worker in auto mode and send the reviewed opening task once.")
      await confirm()
    }
    await invoke(snapshot, action.data)
  }
  if (command !== "review") {
    const current = review(journal, num)
    show(current)
    const attempt = current.mission.attempts.at(-1)
    if (action.success && action.data !== "recover" && attempt?.delivery !== "received") {
      console.error("Delivery unconfirmed. Use review and recover before any further action.")
      process.exitCode = 1
    }
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : "Operator request failed")
  if (action.success) console.error("Review the saved attempt before retrying.")
  process.exitCode = 1
} finally {
  journal.db.close()
}
