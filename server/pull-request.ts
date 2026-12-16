import { z } from "zod"
import { pullRequest, type observation } from "../shared/model.ts"

type PullRequest = z.infer<typeof pullRequest>
type Observation = z.infer<typeof observation>

const githubPr = z.object({
  number: z.int().positive(),
  head: z.object({ sha: z.string() }),
  base: z.object({ ref: z.string(), repo: z.object({ full_name: z.string() }) }),
  state: z.enum(["open", "closed"]),
  merged: z.boolean(),
  merged_at: z.iso.datetime().nullable(),
  merge_commit_sha: z.string().nullable(),
})

const slug = /^[a-z0-9-]+\/[a-z0-9._-]+$/i
const commitSha = /^(?!0+$)(?:[a-f0-9]{40}|[a-f0-9]{64})$/

export async function readPullRequest(pr: PullRequest, request = fetch): Promise<Observation> {
  const scope = { ...pr }
  function observed(state: Observation["state"], mergeCommit?: string): Observation {
    return {
      pr: scope,
      state,
      verified: mergeCommit !== undefined,
      ...(mergeCommit ? { mergeCommit } : {}),
      time: new Date().toISOString(),
      source: "github",
    }
  }

  if (!pullRequest.safeParse(scope).success || !slug.test(scope.repository) || !commitSha.test(scope.head))
    return observed("unknown")
  const [owner, repo] = scope.repository.split("/")
  if (repo === "." || repo === "..") return observed("unknown")

  const abort = new AbortController()
  const timeout = setTimeout(() => abort.abort(), 5000)
  try {
    const response = await request(`https://api.github.com/repos/${owner}/${repo}/pulls/${scope.number}`, {
      method: "GET",
      redirect: "error",
      headers: {
        Accept: "application/vnd.github+json",
        // The 2026-03-10 API removed merge_commit_sha.
        "X-GitHub-Api-Version": "2022-11-28",
        "Cache-Control": "no-cache, no-store",
      },
      signal: abort.signal,
    })
    if (response.status !== 200 || response.redirected) return observed("unknown")

    const parsed = githubPr.safeParse(await response.json())
    if (!parsed.success) return observed("unknown")
    const result = parsed.data
    if (
      result.number !== scope.number ||
      result.head.sha !== scope.head ||
      result.base.ref !== scope.base ||
      result.base.repo.full_name.toLowerCase() !== scope.repository.toLowerCase()
    ) {
      return observed("unknown")
    }

    // GitHub may return a test merge commit before the pull request has merged.
    if (!result.merged) return observed(result.merged_at === null ? result.state : "unknown")
    if (
      result.state !== "closed" ||
      !result.merged_at ||
      !result.merge_commit_sha ||
      !commitSha.test(result.merge_commit_sha)
    ) {
      return observed("unknown")
    }
    return observed("merged", result.merge_commit_sha)
  } catch {
    return observed("unknown")
  } finally {
    clearTimeout(timeout)
  }
}
