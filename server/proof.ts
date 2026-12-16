import { randomBytes, webcrypto } from "node:crypto"
import { challengeLifetimeMs, type Challenge } from "../shared/switch.ts"

export type PublicKey = webcrypto.CryptoKey
export const nonce = () => randomBytes(32).toString("hex")

export function importKey(publicKey: string) {
  return webcrypto.subtle.importKey("raw", Buffer.from(publicKey, "hex"),
    { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"])
}

export function verify(key: PublicKey, text: string, signature: string) {
  return webcrypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key,
    Buffer.from(signature, "hex"), Buffer.from(text))
}

// Each RPC owns its own set. Never evict a live challenge to admit another caller.
export function challenges<T>() {
  const entries = new Map<string, { challenge: Challenge, value: T }>()
  function issue(pluginInstance: string, value: T, deadline: number) {
    if (entries.size >= 64) return
    const expiresAt = Math.min(Date.now() + challengeLifetimeMs, deadline)
    if (expiresAt <= Date.now()) return
    const challenge = { pluginInstance, nonce: nonce(), expiresAt }
    entries.set(challenge.nonce, { challenge, value })
    return { state: "challenge", challenge: { ...challenge } } as const
  }
  function get(id: string) {
    const entry = entries.get(id)
    if (entry && entry.challenge.expiresAt > Date.now()) return entry
  }
  function retire(matches: (value: T) => boolean) {
    for (const [id, entry] of entries)
      if (entry.challenge.expiresAt <= Date.now() || matches(entry.value)) entries.delete(id)
  }
  return { issue, get, retire, clear: () => entries.clear() }
}
