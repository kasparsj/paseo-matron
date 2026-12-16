import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Journal } from "../server/journal.ts"
import { openDatabase } from "../server/database.ts"

import { record, decision, observation as mergeFact } from "../shared/model.ts"

// Inject facts only in the test harness. The plugin cannot write these fields.
class TrialJournal extends Journal {
  trial = true
  recordFixture(num, key, value) {
    if (value.source !== "fixture") throw Error("Expected fixture source")
    const fact = "scope" in value ? decision.parse(value) : mergeFact.parse(value)
    return this.commit(
      "fixture",
      key,
      "fixture",
      { num, fact },
      () => {},
      () => {
        const row = this.db.prepare("SELECT project,body FROM missions WHERE num=?").get(num)
        if (!row) throw Error("Unknown mission")
        const m = record.parse(JSON.parse(row.body))
        if ("scope" in fact) m.decisions.push(fact)
        else m.observations.push(fact)
        m.revision++
        this.db.prepare("UPDATE missions SET body=? WHERE num=?").run(JSON.stringify(m), num)
        this.note(this.header(m.project), "fixture", key, JSON.stringify(fact), num)
        return m.revision
      },
    )
  }
}

export const address = (agentId) => ({ serverId: "ubuntu", workspaceId: "lab", agentId })
export const target = { serverId: "ubuntu", workspaceId: "lab", runtime: "fixture", task: "Update library" }
export const pr = { repository: "example/library", number: 42, head: "a".repeat(40), base: "main" }
export const mission = (key) => ({
  key,
  title: key,
  reachable: true,
  checks: [{ key: "test", title: "Check " + key }],
  target: { ...target, task: "Update " + key },
  next: "Assign " + key,
})
export const intake = {
  key: "intake",
  title: "Release",
  goal: "Upgrade the app",
  instructions: "Ask before merging",
  source: address("requester"),
  returnTo: address("requester"),
  missions: [
    { ...mission("library"), pr, reviewRequired: true },
    mission("docs"),
    {
      ...mission("migration"),
      target: { ...target, serverId: "mac", workspaceId: "app", task: "Migrate app" },
      launchRequired: true,
      depends_on: [{ outcome: "library", gate: "pr_merged" }],
    },
  ],
}
export function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), "journal-"))
  const journal = new TrialJournal(openDatabase(home))
  t.after(() => {
    journal.db.close()
    rmSync(home, { recursive: true })
  })
  const owner = journal.bind(address("coordinator"), 0)
  return { journal, owner, home }
}

export function approval(mission, answer = "approved") {
  const scope = mission.pr
    ? { kind: "merge", pr: mission.pr }
    : { kind: "launch", role: "worker", target: mission.target }
  return { scope, revision: mission.planRevision, answer, source: "fixture", time: new Date().toISOString() }
}
export function observation(changes = {}) {
  return {
    pr,
    state: "merged",
    mergeCommit: "b".repeat(40),
    verified: true,
    time: new Date().toISOString(),
    source: "fixture",
    ...changes,
  }
}
