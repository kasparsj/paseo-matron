# Shared mission experiment on public Journal

16 December 2026. Passed against [public Journal e407d2d](https://github.com/Matronhq/matron-journal/tree/e407d2d0f0d8b77823520d0ef4d4fa6c7e6200e3) with the checkout's test helper, Node 22 and already available local dependencies. This tests the [connected mode proposal](connected-journal.md) at the Journal protocol boundary. No installed plugin, live customer data, real human approval or Matron application UI was involved.

| Check | Result |
| --- | --- |
| Seed a native project and mission before pairing the second agent | Both returned 201 |
| Start, approve and claim a device, then list projects and read the existing mission | All returned 200. Project ID matched |
| Read from a different account, create without an origin or join through an unknown conversation | Each returned 404 |
| Register a participant via WebSocket, join and post progress twice using one key | Join returned 200. Milestone returned 201 then 200 with the same ID. Client saw one milestone and two conversations |
| Leave and continue through the original agent | Client saw updated status, retained milestone and ended participant link. The original coordinator remained selected |
| Revoke the paired device | Adapter read returned 401. Original agent still read the mission |

The server ran in memory on loopback. Account creation, device approval and participant activity were scripted. The newly paired device represented the future adapter. No user token was given to it. Read and write calls used distinct credentials. The test did not interrupt a request, change device identity during a retry or verify private-project filtering within one account.

## Repeat

From the pinned Journal checkout with its test dependencies available, pass this block to `node --input-type=module` on standard input. The first client and agent are test fixtures. The second agent uses normal device pairing.

```js
import { startTestServer, makeWsClient } from './test/helpers.js'
import { createUser, createAgent, createClientDevice } from './src/auth.js'
import assert from 'node:assert/strict'
const s = await startTestServer({bind:'127.0.0.1'})
const sockets = []
try {
  const account = await createUser(s.db,'trial','fixture')
  const ui = createClientDevice(s.db,account.id,'client').token
  const native = createAgent(s.db,account.id,'native').token
  const other = createAgent(s.db,(await createUser(s.db,'other','fixture')).id,'other').token
  async function call(token,path,body,expected=200,method=body?'POST':'GET',key) {
    const headers = key ? {'Idempotency-Key':key} : {}
    const r = await s.http(path,{method,token,body,headers})
    console.log(method,path.split('/')[1],r.status,r.json?.error??'')
    assert.equal(r.status,expected)
    return r.json
  }
  async function connect(token) {
    const ws = await makeWsClient(s.base,{token,cursor:null})
    sockets.push(ws)
    await ws.waitFor(f=>f.op==='hello_ok')
    return ws
  }
  const viewer = await connect(ui)
  async function register(token,id) {
    const ws = await connect(token)
    ws.send({op:'convo_upsert',convo_id:id,title:id,session_state:'waiting'})
    await viewer.waitFor(f=>f.type==='convo_meta' && f.convo_id===id)
    return ws
  }
  await register(native,'original')
  await call(ui,'/coordinator',{convo_id:'original'},200,'PUT')
  const {project} = await call(ui,'/projects',{title:'Shared trial'},201)
  const {mission} = await call(native,'/missions',{title:'Guide',project:project.id,convo_id:'original'},201)
  const path = '/missions/'+mission.id
  const pair = await call(null,'/pair/start',{})
  await call(ui,'/pair/approve',{pair_code:pair.pair_code,agent_name:'adapter'})
  const claim = await call(null,'/pair/claim',{poll_token:pair.poll_token})
  const adapter = claim.token
  assert.ok((await call(adapter,'/projects')).projects.some(p=>p.id===project.id))
  assert.equal((await call(adapter,path)).mission.project_id,project.id)
  await call(other,path,undefined,404)
  await call(adapter,'/missions',{title:'New',attach:false},404)
  await call(adapter,path+'/join',{convo_id:'unknown'},404)
  const worker = await register(adapter,'participant')
  await call(adapter,path+'/join',{convo_id:'participant',role:'Reviewer'})
  const note = {convo_id:'participant',mission:mission.id,kind:'progress',title:'Review complete'}
  const post = code=>call(adapter,'/milestones',note,code,'POST','probe-review')
  const first = await post(201)
  assert.equal((await post(200)).milestone.id, first.milestone.id)
  const detail = await call(ui,path)
  assert.equal(detail.milestones.length,1)
  assert.equal(detail.conversations.length,2)
  await call(adapter,path+'/leave',{convo_id:'participant'})
  worker.close()
  await call(native,path,{status:'Continued in Matron',convo_id:'original'},200,'PATCH')
  const result = await call(ui,path+'?history=1')
  assert.equal(result.mission.status,'Continued in Matron')
  assert.equal(result.milestones.length,1)
  assert.ok(result.conversations.find(c=>c.id==='participant').ended_at)
  assert.equal((await call(ui,'/coordinator')).convo_id,'original')
  await call(ui,'/devices/'+claim.device_id+'/revoke',{})
  await call(adapter,path,undefined,401)
  assert.equal((await call(native,path)).mission.status,'Continued in Matron')
  console.log('PASS')
} finally {
  for (const ws of sockets) ws.close()
  await s.close()
}
```
