import assert from "node:assert/strict"
import { subtle } from "node:crypto"
import { setupMessage, setupRpc } from "../../shared/switch.ts"
import { firstMessage, firstViewerRpc, message, viewerRpc } from "../../shared/viewer.ts"

// Independent caller. Send only the frozen wire shapes, including for the installed daemon.
export async function signer(send, target) {
  const keys = await subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"])
  const publicKey = Buffer.from(await subtle.exportKey("raw", keys.publicKey)).toString("hex")
  const sign = async text => Buffer.from(await subtle.sign({ name: "ECDSA", hash: "SHA-256" },
    keys.privateKey, Buffer.from(text))).toString("hex")
  const intent = fields => ({ ...target, publicKey, ...fields })
  const setup = request => send(setupRpc, request)
  const first = request => send(firstViewerRpc, request)
  const viewer = request => send(viewerRpc, request)
  const challenge = fields => setup({ action: "challenge", intent: intent(fields) })
  const reserve = ({ scope, session }) => first({ action: "challenge", scope, session })
  const proof = async ({ nonce }, text) => ({ action: "prove", nonce, signature: await sign(text) })
  async function prepare(fields) {
    const reply = await challenge(fields)
    assert.equal(reply.state, "challenge")
    return proof(reply.challenge, setupMessage(intent(fields), reply.challenge))
  }
  async function open(session) {
    const reply = await reserve(session)
    assert.equal(reply.state, "challenge")
    return proof(reply.challenge, firstMessage(session, reply.challenge))
  }
  async function request({ scope, session }, seq, action, id) {
    const signature = await sign(message(scope, session, seq, action, id))
    return { scope, session, seq, action, signature, ...(id === undefined ? {} : { id }) }
  }
  return { publicKey, intent, setup, first, viewer, challenge, reserve, proof, prepare, open, request,
    act: async fields => setup(await prepare(fields)), read: async (...args) => viewer(await request(...args)) }
}

export const pair = { action: "pair" }
export const check = ({ ticket }) => ({ action: "check", ticket })
export const confirm = ({ ticket, source }) => ({
  action: "confirm", ticket, accountId: source.accountId, deviceId: source.deviceId,
})

export async function review(a, user) {
  const pending = await a.act(pair)
  assert.equal(pending.state, "pairing")
  await user.approve(pending.code)
  const result = await a.act(check(pending))
  assert.equal(result.state, "review")
  assert.notEqual(result.ticket, pending.ticket)
  assert.equal(result.source.accountId, user.id)
  return result
}

export async function enroll(b, scope, user) {
  const pending = await b.viewer({ action: "start", scope, publicKey: b.publicKey })
  assert.equal(pending.state, "pairing")
  await user.approve(pending.code)
  const session = { scope, session: pending.session }
  const result = await b.read(session, 1, "claim")
  assert.equal(result.state, "ready")
  assert.deepEqual(result.view.projects.map(p => p.id), [user.project.id])
  return { ...session, deviceId: result.view.source.deviceId }
}

// Observe the real Journal, including secrets that must never appear in replies or logs.
export function audit(f) {
  const traffic = []
  const agents = new Map()
  const reads = []
  const secrets = [f.alice.token, f.bob.token, f.alice.native, f.bob.native]
  const counts = { starts: 0, approvals: 0, claims: 0 }
  f.http.prependListener("request", (req, res) => {
    traffic.push(req.method + " " + req.url)
    if (req.method === "GET" && /^\/(projects|missions)(\/|$)/.test(req.url)) {
      reads.push(agents.get(req.headers.authorization))
    }
    if (!req.url.startsWith("/pair/")) return
    const end = res.end.bind(res)
    res.end = (body, ...rest) => {
      if (res.statusCode === 200) {
        const data = JSON.parse(String(body))
        if (req.url === "/pair/start") {
          counts.starts++
          secrets.push(data.poll_token)
        }
        if (req.url === "/pair/approve") counts.approvals++
        if (req.url === "/pair/claim" && data.status === "approved") {
          counts.claims++
          secrets.push(data.token)
          agents.set("Bearer " + data.token, data.device_id)
        }
      }
      return end(body, ...rest)
    }
  })
  function redacted(value) {
    const text = JSON.stringify(value)
    assert.ok(!secrets.some(secret => text.includes(secret)), "Journal credential exposed")
    assert.ok(!/poll_token|privateKey|BEGIN PRIVATE KEY|\bbinding\b/i.test(text), "Private field exposed")
  }
  const devices = async (user = f.alice) => (await f.call(user.token, "/devices")).devices.map(d => d.device_id)
  return { traffic, reads, pairs: counts, redacted, devices }
}
