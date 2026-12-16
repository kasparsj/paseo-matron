import test from "node:test"
import assert from "node:assert/strict"
import { fixture } from "../fixture.mjs"
import { journalFixture } from "./fixture.mjs"
import { connect, status, switchStandalone } from "../../server/connected.ts"
import { viewers } from "../../server/viewer.ts"
import { createViewer } from "../../client/proof.ts"
import { viewerRpc } from "../../shared/viewer.ts"

const denied = { state: "denied" }

async function setup(t) {
  const { home } = fixture(t)
  const f = await journalFixture(t)
  const operator = await connect(home, f.base, f.alice.name, f.alice.approve, async () => true)
  const { scope } = status(home)
  const server = viewers(home, scope)
  t.after(server.close)
  const send = async input => viewerRpc.output.parse(await server.handle(viewerRpc.input.parse(input)))
  async function start(user = f.alice) {
    const key = await createViewer()
    const pair = await send({ scope, action: "start", publicKey: key.publicKey })
    assert.equal(pair.state, "pairing")
    await user.approve(pair.code)
    let seq = 0
    return async (action, id) => {
      const signature = await key.sign(scope, pair.session, ++seq, action, id)
      return { scope, session: pair.session, seq, action, signature, ...(id ? { id } : {}) }
    }
  }
  return { ...f, operator, send, start, home }
}

test("wrong account cannot read, signatures bind the record and concurrent replay succeeds only once", async t => {
  const f = await setup(t)
  const reads = []
  f.http.on("request", req => { if (req.url.startsWith("/projects")) reads.push(req.url) })
  const wrong = await f.start(f.bob)
  assert.deepEqual(await f.send(await wrong("claim")), denied)
  assert.deepEqual(reads, [])
  const sign = await f.start()
  const claim = await sign("claim")
  const replies = await Promise.all([f.send(claim), f.send(claim)])
  assert.deepEqual(replies.map(r => r.state).sort(), ["denied", "ready"])
  const req = await sign("project", f.alice.project.id)
  assert.deepEqual(await f.send({ ...req, id: f.hidden.id }), denied)
  assert.deepEqual(reads, ["/projects"])
  assert.equal((await f.send(req)).state, "ready")
  assert.deepEqual(await f.send(await sign("mission", f.secret.id)), denied)
  assert.deepEqual(await f.send(await sign("projects")), denied)
})

test("logout discards in-flight records and operator revocation blocks independently paired viewers", async t => {
  const f = await setup(t)
  const sign = await f.start()
  assert.equal((await f.send(await sign("claim"))).state, "ready")
  const held = Promise.withResolvers()
  function intercept(req, res) {
    if (req.url !== "/projects") return
    f.http.off("request", intercept)
    const end = res.end.bind(res)
    res.end = (...args) => {
      held.resolve(() => end(...args))
      return res
    }
  }
  f.http.prependListener("request", intercept)
  const read = f.send(await sign("projects"))
  const release = await Promise.race([held.promise, read.then(() => assert.fail("Read not held"))])
  try {
    assert.deepEqual(await f.send(await sign("logout")), { state: "closed" })
  } finally {
    release()
  }
  assert.deepEqual(await read, denied)
  const second = await f.start()
  assert.equal((await f.send(await second("claim"))).state, "ready")
  await f.alice.revoke(f.operator.deviceId)
  assert.deepEqual(await f.send(await second("projects")), denied)
})

test("pending pairing expires, authorized access survives overnight until a backend change", async t => {
  const f = await setup(t)
  let now = Date.now()
  t.mock.method(Date, "now", () => now)
  const first = await f.start()
  now += 601000
  assert.deepEqual(await f.send(await first("claim")), denied)
  const next = await f.start()
  const result = await f.send(await next("claim"))
  assert.equal(result.state, "ready")
  now += 12 * 60 * 60 * 1000
  assert.equal((await f.send(await next("projects"))).state, "ready")
  const last = await f.start()
  assert.equal((await f.send(await last("claim"))).state, "ready")
  switchStandalone(f.home)
  assert.deepEqual(await f.send(await next("projects")), denied)
  assert.deepEqual(await f.send(await last("projects")), denied)
})
