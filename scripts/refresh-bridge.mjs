#!/usr/bin/env -S node --experimental-vm-modules --disable-warning=ExperimentalWarning

import { execFileSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { SourceTextModule } from "node:vm"

const upstream = "https://github.com/Matronhq/matron-bridge.git"
const commit = "08efbbd4b9a886f4442f4cdd137aecbde42deec3"
const destination = fileURLToPath(new URL("../server/bridge/", import.meta.url))
const files = {
  "convo-status-format.js": ["./session-status.js"],
  "integration-text.js": ["./peer-text.js"],
  "missions-format.js": ["./convo-status-format.js", "./sharing-format.js", "./integration-text.js"],
  "missions-tools.js": [],
  "peer-text.js": [],
  "person-ref.js": [],
  "projects-format.js": ["./missions-format.js", "./integration-text.js"],
  "projects-tools.js": ["./projects-format.js"],
  "session-status.js": ["node:os", "node:child_process"],
  "sharing-format.js": ["./peer-text.js", "./person-ref.js"],
}

function inspectImports(name, content, expected) {
  const source = content.toString("utf8")
  const { dependencySpecifiers } = new SourceTextModule(source, { identifier: name })
  const unexpected = dependencySpecifiers.filter(specifier => !expected.includes(specifier))
  const missing = expected.filter(specifier => !dependencySpecifiers.includes(specifier))
  const problems = [
    ...unexpected.map(specifier => `unexpected import ${specifier}`),
    ...missing.map(specifier => `missing import ${specifier}`),
  ]
  // The pinned files have no dynamic loader calls. Require review if one appears.
  if (/\b(?:import|require|createRequire)\s*\(/u.test(source)) {
    problems.push("unexpected dynamic import or CommonJS loader")
  }
  return problems.map(problem => `${name}: ${problem}`)
}

function readLocal(path) {
  try {
    return readFileSync(path)
  } catch (error) {
    if (error.code === "ENOENT") return null
    throw error
  }
}

function refresh(check) {
  const scratch = mkdtempSync(join(tmpdir(), "matron-bridge-refresh-"))
  try {
    // Fetch anonymously without inheriting user Git config, helpers or credentials.
    const env = {
      PATH: process.env.PATH,
      HOME: scratch,
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_TERMINAL_PROMPT: "0",
    }
    const git = (...args) => execFileSync("git", args, { cwd: scratch, env })
    git("init", "--quiet")
    git("fetch", "--quiet", "--depth=1", "--no-tags", upstream, commit)
    if (git("rev-parse", "FETCH_HEAD^{commit}").toString().trim() !== commit) {
      throw new Error("Fetched Bridge commit differs from the pin")
    }
    if (!git("cat-file", "blob", `${commit}:LICENSE`).equals(readFileSync(join(destination, "LICENSE")))) {
      throw new Error("Bridge license differs from the pin. Review before refreshing.")
    }

    const problems = []
    const snapshot = Object.entries(files).map(([name, expected]) => {
      const content = git("cat-file", "blob", `${commit}:lib/${name}`)
      problems.push(...inspectImports(name, content, expected))
      return { name, content, path: join(destination, "lib", name) }
    })
    if (problems.length) throw new Error(problems.join("\n"))

    const changes = snapshot.filter(({ content, path }) => !readLocal(path)?.equals(content))
    if (check && changes.length) {
      throw new Error(`Files differ from the pin: ${changes.map(({ name }) => name).join(", ")}`)
    }
    for (const { path, content } of changes) writeFileSync(path, content)
    for (const { name, path, content } of snapshot) {
      if (!readFileSync(path).equals(content)) throw new Error(`Verification failed for ${name}`)
    }
    console.log(`Verified ${snapshot.length} Bridge files and license at ${commit}. Updated ${changes.length}.`)
  } finally {
    rmSync(scratch, { recursive: true })
  }
}

try {
  const args = process.argv.slice(2)
  if (args.length > 1 || (args.length === 1 && args[0] !== "--check")) {
    throw new Error("Usage: scripts/refresh-bridge.mjs [--check]")
  }
  refresh(args[0] === "--check")
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
