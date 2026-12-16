# Paseo dispatch investigation

16 December 2026. Start with one plugin on Ubuntu. Test the server SDK before installing anything on another machine. The CLI and its bundled plugin package both report `0.19.2`. A fresh `list_hosts` call returned one registered MacBook Pro (2), online at `0.21.5`. The roadmap's earlier observation was `0.21.3`. Neither observation establishes uptime or remote plugin support.

## What the two interfaces allow

| Question | Coordinator using connected MCP tools | Plugin server using the installed SDK |
| --- | --- | --- |
| Can we choose a destination? | `list_hosts` returns server IDs. Pass `serverId` and an explicit destination `workspaceId` to `create_agent`. | Try `await paseo.hosts.client(serverId)` for a registered remote host. Use the supplied local `paseo` for Ubuntu. Check the workspace on that target before creation. |
| Can we bind before work starts? | `initialPrompt` is required. For the trial, use a harmless readiness prompt that requests a reply only. Record the returned agent before sending the real task. | `target.workspaces.ref(workspaceId).agents.create(options)` accepts optional `prompt`, `agentId`, `idempotencyKey` and `onEvent`. Test omission of the prompt and check the actual timeline before enabling automatic launch. |
| Can we retry after silence? | No caller-supplied creation key in this tool schema. Labels can change. Recent-agent lists can omit results. Stop and reconcile. | The daemon stores creation receipts. Reuse an identical request on the original daemon only after validating that path. An unknown outcome requires inspection. A later prompt is a second operation with separate delivery risk. |
| How do we learn the result? | Request `notifyOnFinish`, inspect activity and collect evidence. Queue a message to a busy worker if it must wait. | Observe local `agent.turn.after` and permission hooks. Turn IDs can be null and a newer turn can displace the relevant history. Refetch the bound agent. Remote hook delivery is untested. |

For the coordinator, contribute tools on `agent.open.before` for interactive opens only. Check the current binding again in each handler using the supplied agent context. An already-open agent may retain tools after replacement. Never treat a label, provider prompt or claimed caller ID as authority. Use a server handler for the screen's queries. Reopen the coordinator during testing and check tool availability on the chosen provider. See [Paseo hooks](https://paseo.sh/docs/plugins/hooks.md), [plugin reference](https://paseo.sh/docs/plugins/reference.md) and [MCP reference](https://paseo.sh/docs/mcp.md).

## Evidence and limits

Paths below are relative to the installed CLI's `node_modules/@getpaseo/`. They are inspection points only. Plugin code should use public exports.

- `server/dist/server/server/plugins/plugin-process.js` constructs the server API. `client/dist/hosts/index.d.ts`, `client/dist/index.d.ts` and `client/dist/index.js` describe host routing, workspace creation of agents and forwarding of request options.
- `plugin/dist/server/lifecycle.d.ts` and `agent-tools.d.ts` define payloads and tool context. `server/dist/server/server/agent/tools/paseo-tools.js` and the connected tool schemas describe the manual interface.
- `server/dist/server/server/session.js` passes the creation key or falls back to the transport request ID. `creation/index.js` in the same directory stores a request fingerprint, allocated identity and execution stage. It checks completed resources and can report an uncertain result after interruption. Silently switching hosts would bypass that receipt.
- `client/dist/creation/index.js` has a legacy fallback that can drop the key when a prompt is present and reject caller-selected IDs. Test each destination. A TypeScript signature alone cannot establish recovery.

## Repeatable receipt check

Passed on Node 22.22.0 with the installed Ubuntu package. Two concurrent calls shared one fake creation. A changed request conflicted. After a simulated failure with no resource, a new service instance retried with the same agent ID. When the fixture reported that the resource existed, a further replay stayed uncertain without another call. This tests the daemon component with temporary files. It does not exercise a live agent, remote transport, a successful prompt or process termination.

Run from the package directory described above with `node --input-type=module` reading the following JavaScript on standard input.

```js
import {CreationService} from './server/dist/server/server/creation/index.js'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import assert from 'node:assert/strict'
const dir=await mkdtemp(tmpdir()+'/matron-test-')
try {
 const service=()=>new CreationService(dir,console)
 let calls=0
 const input={kind:'agent',key:'trial',request:{title:'trial'},hasAgent:true,exists:async()=>false,createAgent:async()=>{calls++; throw Error('fake interruption')}}
 const s=service()
 const [a,b]=await Promise.all([s.create(input),s.create(input)])
 assert.equal(calls,1)
 assert.equal(a.agentId,b.agentId)
 assert.equal(a.outcomeUnknown,false)
 await assert.rejects(service().create({...input,request:{title:'change'}}),/agent_request_key_conflict/)
 const ambiguous={...input,exists:async()=>true}
 const c=await service().create(ambiguous)
 assert.equal(c.agentId,a.agentId)
 assert.equal(c.outcomeUnknown,true)
 const d=await service().create(ambiguous)
 assert.equal(d.outcomeUnknown,true)
 assert.equal(calls,2)
 console.log('PASS',calls)
} finally {await rm(dir,{recursive:true})}
```
