import type { PluginHandlerContext } from "@getpaseo/plugin/server"
import { refreshPullRequest } from "./dispatch.ts"
import type { Journal } from "./journal.ts"
import { approved } from "./rules.ts"

// Only a match against an operator-approved public PR can trigger network
// traffic. Never fetch the notification URL or trust its state or commit.
async function notifyPullRequest(journal: Journal, url: string, request = fetch) {
  const match = /^https:\/\/github\.com\/([a-z0-9-]+\/[a-z0-9._-]+)\/pull\/([1-9]\d*)\/?$/i.exec(url)
  if (!match) return
  const missions = journal.dashboard().projects.flatMap(p => p.missions)
  await Promise.allSettled(missions.filter(m => m.pr?.repository.toLowerCase() === match[1].toLowerCase()
    && m.pr.number === Number(match[2]) && approved(m, "merge", false))
    .map(m => refreshPullRequest(journal, m.num, request))).then(results => {
      if (results.some(r => r.status === "rejected")) throw Error("PR recheck failed")
    })
}

export function notifications(journal: Journal, request = fetch) {
  let stopped = false
  let started = false
  const releases: (() => Promise<void>)[] = []
  const pending = new Set<Promise<void>>()
  const warn = () => console.warn("Matron PR watch unavailable. Use operator recheck.")
  function track(work: Promise<void>) {
    const task = work.catch(warn)
    pending.add(task)
    void task.finally(() => pending.delete(task))
  }

  function hint(url?: string) {
    if (url && !stopped) track(notifyPullRequest(journal, url, request))
  }

  return {
    // The SDK supplies paseo in handlers and hooks, not at contribution time.
    start(paseo: PluginHandlerContext["paseo"]) {
      if (started || stopped) return
      started = true
      try {
        const checkout = paseo.observeEvents(["checkout_status_update"])
        releases.push(() => checkout.release())
        checkout.subscribe({
          snapshot() {},
          update(event) {
            if (event.type === "checkout_status_update") hint(event.payload.prStatus?.status?.url)
          },
          error: warn,
        })
        void checkout.ready.catch(warn)
      } catch {
        warn()
      }
      track((async () => {
        const { subscription } = await paseo.workspaces.list({ subscribe: {} })
        if (stopped) return subscription.release()
        releases.push(() => subscription.release())
        subscription.subscribe({
          snapshot({ entries }) {
            for (const workspace of entries) hint(workspace.githubRuntime?.pullRequest?.url)
          },
          update(event) {
            if (event.type === "workspace_update" && event.payload.kind === "upsert")
              hint(event.payload.workspace.githubRuntime?.pullRequest?.url)
          },
          error: warn,
        })
      })())
    },
    async stop() {
      stopped = true
      await Promise.allSettled([...pending, ...releases.map(release => release())])
    },
  }
}
