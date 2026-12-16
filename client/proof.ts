import { setupMessage, type Challenge, type FirstSession, type SetupIntent } from "../shared/switch.ts"
import { firstMessage, message, type SignedAction } from "../shared/viewer.ts"

function hex(bytes: ArrayBuffer) {
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("")
}

export type Viewer = Awaited<ReturnType<typeof createViewer>>

// The private key stays in this closure for setup and the lifetime of this loaded client.
export async function createViewer() {
  const subtle = globalThis.crypto.subtle
  const keys = await subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"])
  if (keys.privateKey.extractable || typeof TextEncoder === "undefined") throw Error("Signing unavailable")
  async function sign(text: string) {
    return hex(await subtle.sign({ name: "ECDSA", hash: "SHA-256" }, keys.privateKey, new TextEncoder().encode(text)))
  }
  return {
    publicKey: hex(await subtle.exportKey("raw", keys.publicKey)),
    setup: (intent: SetupIntent, challenge: Challenge) => sign(setupMessage(intent, challenge)),
    first: (session: FirstSession, challenge: Challenge) => sign(firstMessage(session, challenge)),
    sign: (scope: string, session: string, seq: number, action: SignedAction, id?: string) =>
      sign(message(scope, session, seq, action, id)),
  }
}
