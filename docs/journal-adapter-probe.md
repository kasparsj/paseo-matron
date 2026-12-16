# Can an adapter use Journal unchanged?

**Yes, with Matron identities and user participation.** The server accepted a plan, kept the same project on replay, enforced a prerequisite and remembered a worker across restart. A Paseo agent alone cannot supply the verified user event required by this intake route.

## Actual experiment

On 16 December 2026 the same Node 22.22.0 probe passed against a temporary archive of `matron-journal-private` at `fb6407a46465` and the clean `matron-launch-approval-journal` worktree at `a657abe59749`. Both used the latter checkout's installed dependencies. Each run started a loopback test server with a fresh file database. Fixture helpers created only a test user and two device credentials. Conversation registration, coordinator selection, intake, attachment and reads went through the service's WebSocket and HTTP interfaces. No live credentials or existing database were used.

| Operation | Observed on both revisions |
| --- | --- |
| Agent creates an ordinary project without a conversation | HTTP 201 |
| Agent creates an unattached mission without a conversation or with an unknown ID | 404 for each |
| Register three top-level conversations via agent `convo_upsert` | A client observed three metadata events |
| Choose coordinator with agent credentials, then client credentials | 403, then 200 |
| Cite a missing sequence, then a real agent-published text event | 404, then 403 with `unverified_source` |
| Cite a client-sent user event, repeat it, then change the plan | 201, 200 with the same project ID, then 409 with `intake_conflict` |
| Join an existing conversation to a merge-dependent mission, then a different conversation to its ready predecessor | 409 with `continuation_blocked`, then 200 |
| Read detail, close the server, reopen the database and read again | Same assigned worker and blocked dependent. Replay still returned the original project ID. |

The decisive difference is verified authorship (`matron-launch-approval-journal/src/said.js`). The coordinator setting (`matron-launch-approval-journal/src/coordinator-http.js`) also belongs to the client. A real adapter would need to associate a user action in a trusted client with the Journal event. Forwarding an agent summary through a privileged client credential would lose that distinction.

This test covers ordinary mission join (`matron-launch-approval-journal/src/missions-http.js`) for an existing conversation. It does not exercise a Paseo worker, cross-host routing, a signed client decision or Matron's managed `join-spawn` protocol. A Journal conversation is a test stand-in here. The service records its identity, not proof of a running Paseo agent. Restart means a new server instance against the same file after orderly shutdown.

## Reproduce

Run the following from the root of either matching Journal checkout with its dependencies available. Pass the block to `node --input-type=module` on standard input. The test helpers (`matron-launch-approval-journal/test/helpers.js`) provide the server and socket clients.

```js
import {startTestServer, makeWsClient} from './test/helpers.js'
import {createUser,createAgent,createClientDevice} from './src/auth.js'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
const dir=mkdtempSync(join(tmpdir(),'journal-probe-'))
const start=()=>startTestServer({dbPath:join(dir,'fixture.db'),bind:'127.0.0.1'})
let s=await start()
const sockets=[]
async function open(token) {
 const ws=await makeWsClient(s.base,{token,cursor:null})
 sockets.push(ws)
 await ws.waitFor(f=>f.op==='hello_ok')
 return ws
}
async function stop() {
 for(const ws of sockets.splice(0)) ws.close()
 await s.close()
}
try {
 const user=await createUser(s.db,'probe','local-test')
 const client=createClientDevice(s.db,user.id,'test-client').token
 const agent=createAgent(s.db,user.id,'test-agent').token
 const call=async(path,body,expected,token=agent,method='POST')=>{
  const r=await s.http(path,{body,token,method})
  console.log(method,path.split('/')[1],r.status,r.json?.error??r.json?.blocked_by??'')
  assert.equal(r.status,expected)
  return r.json
 }
 const mission={title:'Standalone',attach:false}
 await call('/projects',{title:'Control'},201)
 await call('/missions',mission,404)
 await call('/missions',{...mission,convo_id:'unknown'},404)
 const ui=await open(client), bridge=await open(agent)
 for(const id of ['coord','worker','other']){
  bridge.send({op:'convo_upsert',convo_id:id,title:id,session_state:'waiting'})
  await ui.waitFor(f=>f.type==='convo_meta'&&f.convo_id===id)
 }
 const who={convo_id:'coord'}
 await call('/coordinator',who,403,agent,'PUT')
 await call('/coordinator',who,200,client,'PUT')
 const plan={...who,project:{title:'Trial'},outcomes:[{key:'a',title:'Library'},{key:'b',title:'App',depends_on:[{outcome:'a',gate:'pr_merged'}]}]}
 const intake='/projects/intakes'
 await call(intake,{...plan,source_seq:999999},404)
 bridge.send({op:'publish',...who,type:'text',payload:{body:'Agent copy'}})
 const copy=await ui.waitFor(f=>f.payload?.body==='Agent copy')
 assert.equal((await call(intake,{...plan,source_seq:copy.seq},403)).error,'unverified_source')
 ui.send({op:'send',...who,type:'text',payload:{body:'Plan library and app'}})
 plan.source_seq=(await ui.waitFor(f=>f.payload?.body==='Plan library and app')).seq
 const {project,outcomes:[a,b]}=await call(intake,plan,201)
 assert.equal((await call(intake,plan,200)).project.id,project.id)
 await call(intake,{...plan,project:{title:'Changed'}},409)
 const assign=(m,id,status)=>call('/missions/'+m.id+'/join',{convo_id:id},status)
 assert.equal((await assign(b,'other',409)).blocked_by,'continuation_blocked')
 await assign(a,'worker',200)
 const check=async()=>{
  const {continuation:c}=await call('/projects/'+project.id,undefined,200,agent,'GET')
  const row=id=>c.missions.find(m=>m.id===id)
  assert.equal(row(a.id).state,'assigned')
  assert.equal(row(a.id).worker_convo_id,'worker')
  assert.equal(row(b.id).state,'blocked')
  console.log('assigned + blocked verified')
 }
 await check()
 await stop()
 s=await start()
 await check()
 assert.equal((await call(intake,plan,200)).project.id,project.id)
} finally {await stop();rmSync(dir,{recursive:true})}
```
