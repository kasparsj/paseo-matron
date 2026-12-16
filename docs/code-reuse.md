# Including Matron code unchanged

**Historical Phase 1 evidence.** For Phase 2, follow the [public Bridge migration](upstream-bridge.md#phase-2-migration-checklist).

16 December 2026. For the [manual trial](manual-trial.md), start with selected Bridge exports. Keep the existing source intact and supply Paseo data at the boundary. This assessment counts working entry points, since whole-file line counts include unused features.

The [follow-up decision](reuse-decision.md) includes an offline compiler test and a live local Journal fixture. The direct imports below were the initial check.

## Verified candidates

Direct Node imports from Bridge (`matron-bridge-private/lib/`) at `62b61530c357` exercised seven entry points across five unchanged files. The files total 1,357 physical lines including comments and unrelated functions. This is the size of the source files inspected, not the amount of work saved.

| File under lib | What ran unchanged | New work or limits |
| --- | --- | --- |
| project-continuation-schema.js | `projectIntakeSchema.parse` on two outcomes with a merge dependency | Requires compatible Zod. Use the project and outcomes fields. Validate graph references, cycles and trusted provenance separately. |
| projects-format.js | `projectLine`, `openMissions` | Map activity counts. Avoid detail output that instructs agents to call Matron's `agent_session_start`. |
| missions-format.js | `missionLine`, `statusLine` | Map mission numbers, activity, conversation counts and timestamps accurately. Omitted counts can display as zero. |
| projects-tools.js | `createProjectsHandlers(...).list` | Provide a session lookup and client. Retain the existing filter and pagination if useful. |
| missions-tools.js | `createMissionsHandlers(...).list` | Same boundary. Test writes separately before using any. |

Keep the five entry files with their relative imports at a pinned revision if adopted. They cannot simply be copied alone. The formatters alone bring six supporting files, including session status code using Node APIs. Keep these imports server-side. First test an isolated plugin bundle without access to the sibling repos. Compare its output with the original tests. Skip a handler if reproducing its Matron-specific client contract takes more code than the behavior it supplies.

## Where reuse changes the architecture

- Journal continuation (`matron-launch-approval-journal/src/project-continuation.js`) at `a657abe59749` spans 488 lines. Following single-line relative static imports recursively from that file reached 110 files including the starting file, about 34,000 physical lines. This measures coupling, not final bundle size. The graph checker inside `normalizePlan` is private and calls item and mission validators. It could be extracted without rewriting its algorithm, but that requires a source change.
- To retain substantially more backend code unchanged, run the existing Journal as a service and build an adapter that registers genuine Matron conversations, devices, user messages and worker assignments. Test one intake through verified worker attachment and restart before adopting that design. It introduces a second identity system. The [existing API](journal-fit.md) cannot accept a Paseo-only origin. The [service probe](journal-adapter-probe.md) tested ordinary attachment and restart with Matron test credentials. Real Paseo identity mapping remains untested.
- For a standalone plugin, keep storage, caller authorization, decision capture, worker dispatch and recovery Paseo-specific. Matron's ten-minute retry key (`matron-bridge-private/lib/missions-idem.js`) cannot identify a durable launch. The Web approval card assumes Matron clients and UI. Use its test scenarios as acceptance criteria.

## Reproduce the handler probe

From `matron-bridge-private`, run the following with `node --input-type=module` on standard input. The fake client uses a local session key only. Never pass this key as proof of a real Matron identity. A Paseo wrapper must derive the caller from the server context and check project access before invoking a handler.

```js
import assert from 'node:assert/strict'
import {createProjectsHandlers} from './lib/projects-tools.js'
import {createMissionsHandlers} from './lib/missions-tools.js'
const roomId='test-agent'
const sessions=new Map([[roomId,{roomId}]])
for(const [factory,key] of [[createProjectsHandlers,'projects'],[createMissionsHandlers,'missions']]){
 const client={list:async ({state})=>({status:200,data:{[key]:[{num:1,title:'Example',state}]}})}
 const h=factory({sessions,client,journalConvoIdFor:s=>s.roomId})
 const r=await h.list({roomId})
 assert.equal(r.status,200)
 assert.equal(r.body[key][0].title,'Example')
 assert.equal((await h.list({roomId,state:'invalid'})).status,400)
 console.log(key,'passed')
}
```

Both list calls returned the test row and rejected an invalid state. The original Bridge suite passed 143 tests with `npm test -- test/{missions-format,projects-format,convo-status-format,projects-tools,missions-tools}.test.js` in Bash. These tests use Vitest. No plugin bundle, provider or Journal writes were tested here.

## Source terms

The inspected Bridge manifest (`matron-bridge-private/package.json`) and Journal manifest (`matron-launch-approval-journal/package.json`) declare `AGPL-3.0-only`. The Web manifest (`matron-launch-approval-web/package.json`) declares `AGPL-3.0-only OR GPL-3.0-only`. Check the specific files, private-source permissions and intended distribution terms before shipping. This inventory does not establish redistribution rights.
