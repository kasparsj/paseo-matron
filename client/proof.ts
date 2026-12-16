import { message, type SignedAction } from "../shared/viewer.ts"

function hex(bytes: ArrayBuffer) {
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("")
}

// One non-exportable signing key per open dashboard. Never persist it in a query cache.
export async function createViewer() {
  const subtle = globalThis.crypto.subtle
  const keys = await subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"])
  return {
    publicKey: hex(await subtle.exportKey("raw", keys.publicKey)),
    async sign(scope: string, session: string, seq: number, action: SignedAction, id?: string) {
      const bytes = new TextEncoder().encode(message(scope, session, seq, action, id))
      return hex(await subtle.sign({ name: "ECDSA", hash: "SHA-256" }, keys.privateKey, bytes))
    },
  }
}
