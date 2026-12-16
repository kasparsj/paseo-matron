# Standalone plugin reuse probe

**Historical Phase 1 evidence.** For Phase 2, follow the [public Bridge migration](upstream-bridge.md#phase-2-migration-checklist).

Paseo `0.19.2` compiled and evaluated the unchanged Matron Bridge project and mission handlers from revision `62b61530c357`. The test used the installed server compiler and bundle evaluator offline. After compilation it moved the copied sources and removed the fixture's dependency link, then ran the compiled bundle.

| Exercised behavior | Result |
| --- | --- |
| Project create, list and get by number | Passed. The handler forwarded the caller key and idempotency key and returned the stored project. |
| Mission create, list, get by number and update by number | Passed. Create sent the parent project and `attach:false`, and the handler checked mission detail before reporting success. |
| Invalid title and unknown session | Passed. The handler rejected both before creating another mission. |
| Project and mission summaries | Passed. The formatter exports rendered records returned by the fake service. |

The probe used 18 Bridge source files with 4,157 physical lines. A matching esbuild metafile identified the import closure. The actual Paseo server bundle was 50,527 bytes including the fixture and excluding the host-provided Zod and Node runtime. Source lines include unused functions and comments. The file count measures what the compiler needed to see. These results extend the earlier direct Node imports. [Code reuse inventory](code-reuse.md)

## Consequence for the design

The fake service needed only three project methods and four mission methods for these operations. The Bridge handlers retain input validation, list options, response normalization and the unattached-mission check. The Paseo side still needs to supply durable rows, authorized actor and project scope, and transactional retry handling. The adapter forwarded sample keys. It did not persist them or deduplicate requests. The session map in the fixture is in memory. Treat the fixture's local caller key as an internal lookup key only.

Keep the unchanged files server-side at a pinned revision if the selected handler contract stays useful. The intake schema can guide the local contract, but the existing intake handler expects a verified Matron message sequence. Do not mount that entry point or other Matron-only actions with a fabricated sequence. The probe did not exercise a live plugin daemon, SDK hook registration, Journal storage or release packaging. Project handlers (`matron-bridge-private/lib/projects-tools.js`) · Mission handlers (`matron-bridge-private/lib/missions-tools.js`)

## Reproduction

Run in Bash from the `paseo-matron` directory with Node `22.22.0`, the installed Ubuntu Paseo CLI layout below and the adjacent Bridge checkout. The installed compiler APIs are used as test harnesses only.

```bash
set -eu
probe_root=$(mktemp -d)
trap 'python3 -c "import shutil,sys; shutil.rmtree(sys.argv[1])" "$probe_root"' EXIT
bridge=$(realpath ../matron-bridge-private)
paseo_packages="$HOME/.local/opt/paseo/lib/node_modules/@getpaseo/cli/node_modules"
compiler_dir="$paseo_packages/@getpaseo/server/dist/server/server/plugins"
mkdir "$probe_root/server"
bridge_files=(
  lib/agent-backend.js lib/agent-spawn.js lib/box-defaults.js lib/convo-status-format.js
  lib/effort-command.js lib/integration-text.js lib/missions-format.js lib/missions-tools.js
  lib/model-aliases.js lib/peer-text.js lib/person-ref.js lib/project-continuation-schema.js
  lib/projects-format.js lib/projects-tools.js lib/session-status.js lib/sharing-format.js
  lib/turn-cause.js lib/user-defaults.js
)
git -C "$bridge" archive 62b61530c357 "${bridge_files[@]}" | tar -xf - -C "$probe_root/server"
wc -l "$probe_root"/server/lib/*.js | tail -1
ln -s "$paseo_packages" "$probe_root/node_modules"
printf '%s\n' '{"type":"module","dependencies":{"zod":"^4"}}' > "$probe_root/package.json"
cat > "$probe_root/index.server.ts" <<'TS'
import assert from 'node:assert/strict'
import { createProjectsHandlers } from './server/lib/projects-tools.js'
import { createMissionsHandlers } from './server/lib/missions-tools.js'
import { projectLine } from './server/lib/projects-format.js'
import { missionLine } from './server/lib/missions-format.js'

export default async function probe() {
  const roomId = 'local-session'
  const session = { roomId, coordinator: true }
  const projects = []
  const missions = []
  const journalConvoIdFor = (actor) => actor.roomId
  const sessions = new Map([[roomId, session]])
  const caller = { roomId }
  const ok = (data, status = 200) => ({ data, status })
  const projectClient = {
    create: async (body, options) => {
      assert.equal(body.convo_id, roomId)
      assert.equal(options.idemKey, 'p1')
      const row = { ...body, num: 1, id: 'p1' }
      projects.push(row)
      return ok({ project: row }, 201)
    },
    list: async () => ok({ projects }),
    get: async (num) => ok({ project: projects.find((row) => row.num === num) }),
  }
  const missionClient = {
    create: async (body, options) => {
      assert.equal(body.convo_id, roomId)
      assert.equal(body.attach, false)
      assert.equal(body.project, 1)
      assert.equal(options.idemKey, 'm1')
      const row = { ...body, num: 2, id: 'm1', project_id: 'p1', project_num: 1 }
      missions.push(row)
      return ok({ mission: row }, 201)
    },
    list: async () => ok({ missions }),
    get: async (id) => ok({
      mission: missions.find((row) => row.num === id || row.id === id),
      conversations: [],
    }),
    update: async (num, patch) => {
      const row = missions.find((entry) => entry.num === num)
      Object.assign(row, patch)
      return ok({ mission: row })
    },
  }
  const p = createProjectsHandlers({ sessions, journalConvoIdFor, client: projectClient })
  const m = createMissionsHandlers({ sessions, journalConvoIdFor, client: missionClient })
  assert.equal((await p.create({ ...caller, title: 'Release', idem_key: 'p1' })).status, 201)
  assert.equal((await m.create({ ...caller, title: 'Ship', project: 1, idem_key: 'm1' })).status, 201)
  assert.equal((await p.list(caller)).body.projects.length, 1)
  assert.equal((await m.list(caller)).body.missions.length, 1)
  assert.match(projectLine((await p.get({ ...caller, num: 1 })).body.project), /Release/)
  assert.match(missionLine((await m.get({ ...caller, num: 2 })).body.mission), /Ship/)
  assert.equal((await m.update({ ...caller, mission: 2, title: 'Ship safely' })).body.mission.title, 'Ship safely')
  assert.equal((await m.create({ ...caller, title: '' })).status, 400)
  assert.equal((await m.create({ roomId: 'unknown', title: 'Forbidden' })).status, 404)
  assert.equal(missions.length, 1)
}
TS
node --input-type=module - "$probe_root" "$compiler_dir" "$paseo_packages" <<'JS'
import { rename, unlink } from 'node:fs/promises'
import path from 'node:path'
const [root, compilerDir, packages] = process.argv.slice(2)
const { compilePlugin } = await import(path.join(compilerDir, 'compiler-build.js'))
const { evaluateBundle } = await import(path.join(compilerDir, 'bundle-evaluator.js'))
const { build } = await import(path.join(packages, 'esbuild/lib/main.js'))
const entry = path.join(root, 'index.server.ts')
const { metafile } = await build({ absWorkingDir: root, entryPoints: [entry],
  platform: 'node', target: 'node20', format: 'cjs', bundle: true, external: ['zod'],
  write: false, metafile: true })
const files = Object.keys(metafile.inputs).filter((file) => file.startsWith('server/lib/')).sort()
console.log('Bundle inputs', files.length, files)
const { serverBundle } = await compilePlugin({ client: null, server: entry })
console.log('Server bundle bytes', Buffer.byteLength(serverBundle))
await rename(path.join(root, 'server'), path.join(root, 'removed-server'))
await unlink(path.join(root, 'node_modules'))
await evaluateBundle(serverBundle)()
console.log('PASS')
JS
```
