import assert from "node:assert/strict"
import test from "node:test"
import { readPullRequest } from "../server/pull-request.ts"

const pr = { repository: "fixture/library", number: 42, head: "a".repeat(40), base: "main" }
const mergeCommit = "b".repeat(40)
const merged = {
  number: pr.number,
  head: { sha: pr.head },
  base: { ref: pr.base, repo: { full_name: "Fixture/Library" } },
  state: "closed",
  merged: true,
  merged_at: "2026-12-16T10:42:00Z",
  merge_commit_sha: mergeCommit,
}

function assertUnverified(result, state = "unknown", scope = pr) {
  assert.deepEqual(result.pr, scope)
  assert.equal(result.source, "github")
  assert.equal(result.state, state)
  assert.equal(result.verified, false)
  assert.ok(!("mergeCommit" in result))
}

test("every PR check reads the same fixed URI afresh and detects a changed head", async () => {
  let calls = 0
  const get = async (url, options) => {
    assert.equal(url, "https://api.github.com/repos/fixture/library/pulls/42")
    assert.equal(options.method, "GET")
    assert.equal(options.redirect, "error")
    const headers = new Headers(options.headers)
    assert.equal(headers.get("x-github-api-version"), "2022-11-28")
    assert.equal(headers.get("cache-control"), "no-cache, no-store")
    assert.equal(headers.has("authorization"), false)
    assert.ok(options.signal instanceof AbortSignal)
    calls++
    return Response.json(calls === 1 ? merged : { ...merged, head: { sha: "c".repeat(40) } })
  }
  const observation = await readPullRequest(pr, get)
  assert.deepEqual(observation, {
    pr,
    state: "merged",
    verified: true,
    mergeCommit,
    source: "github",
    time: observation.time,
  })
  assert.ok(!Number.isNaN(Date.parse(observation.time)))
  assertUnverified(await readPullRequest(pr, get))
  assert.equal(calls, 2)
})

test("wrong, incomplete and contradictory PR results fail closed", async () => {
  for (const change of [
    { number: 7 },
    { base: { ...merged.base, repo: { full_name: "other/library" } } },
    { base: { ...merged.base, ref: "wrong-branch" } },
    { base: { ref: pr.base } },
    { head: {} },
    { state: "open" },
    { merged: false },
    { merged: undefined },
    { merged_at: null },
    { merged_at: "invalid" },
    { merge_commit_sha: undefined },
    { merge_commit_sha: null },
    { merge_commit_sha: "b" },
    { merge_commit_sha: "0".repeat(40) },
  ]) {
    assertUnverified(await readPullRequest(pr, async () => Response.json({ ...merged, ...change })))
  }
})

test("an open or closed unmerged PR stays unverified even with a test merge SHA", async () => {
  for (const state of ["open", "closed"]) {
    assertUnverified(
      await readPullRequest(pr, async () => Response.json({ ...merged, state, merged: false, merged_at: null })),
      state,
    )
  }
})

test("bad scope makes no request, and transport or HTTP errors yield unknown", async () => {
  let reads = 0
  for (const scope of [
    { ...pr, repository: "https://github.com/fixture/library" },
    { ...pr, repository: "fixture/%2e%2e" },
    { ...pr, repository: "fixture/.." },
    { ...pr, number: 0 },
    { ...pr, head: "0".repeat(40) },
  ]) {
    const result = await readPullRequest(scope, async () => {
      reads++
      return Response.json(merged)
    })
    assertUnverified(result, "unknown", scope)
  }
  assert.equal(reads, 0)
  for (const status of [201, 301, 403, 404, 429, 503]) {
    assertUnverified(await readPullRequest(pr, async () => Response.json(merged, { status })))
  }
  assertUnverified(await readPullRequest(pr, async () => new Response(null, { status: 304 })))
  assertUnverified(await readPullRequest(pr, async () => new Response("not JSON")))
  const offline = async () => { throw new Error("offline") }
  assertUnverified(await readPullRequest(pr, offline))
})

test("the read deadline aborts an unanswered request", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] })
  const pending = readPullRequest(pr, async (_url, { signal }) => {
    return new Promise((_, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true })
    })
  })
  t.mock.timers.tick(5000)
  assertUnverified(await pending)
})
