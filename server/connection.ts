// Operator terminal only. Never register enrollment, credentials or tracker reads as plugin RPCs.
import { randomBytes } from "node:crypto"
import { createInterface } from "node:readline/promises"
import { connect, readConnected, status, switchStandalone } from "./connected.ts"
import { origin } from "./backend.ts"

function show(value: unknown) {
  console.log(JSON.stringify(value, null, 2).replace(/[\u007f-\uffff]/g,
    c => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0")))
}

async function confirm(action: string) {
  const challenge = action + " " + randomBytes(4).toString("hex")
  const terminal = createInterface({ input: process.stdin, output: process.stdout })
  try {
    if (await terminal.question('Type "' + challenge + '" to confirm: ') !== challenge) throw Error("Canceled")
  } finally {
    terminal.close()
  }
}

async function main() {
  const [home, command, argument, account, ...rest] = process.argv.slice(2)
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw Error("Use a trusted local operator terminal")
  if (!home || rest.length || (command !== "pair" && account !== undefined)) throw Error("Check connection arguments")
  if (command === "projects" || command === "project" || command === "mission")
    return show(await readConnected(home, command, argument))

  const current = status(home)
  show(current)
  if (command === "status" && !argument) return
  if (command === "pair" && argument && account) {
    show({ endpoint: origin(argument), account })
    await confirm("pair")
    await connect(home, argument, account, async code => {
      console.log("Approve this code in native Matron on the selected account. Press Ctrl+C to cancel.")
      console.log(code)
    }, async verified => {
      show(verified)
      console.log("Check the device in Matron. The operator can read records. The dashboard will deny access.")
      await confirm("connect")
      return true
    })
  } else if (command === "standalone" && !argument && current.mode === "connected") {
    console.log("This forgets the local credential. Revoke the device separately in Matron.")
    await confirm("standalone")
    switchStandalone(home, current.scope)
  } else throw Error("Use status, pair ORIGIN ACCOUNT, projects, project ID, mission ID or standalone")
  console.log("Backend changed. Reload paseo-matron on this daemon and reopen the dashboard.")
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : "Connection failed")
  if (process.argv[3] === "pair") console.error("If a device was issued, revoke it in native Matron.")
  process.exitCode = 1
})
