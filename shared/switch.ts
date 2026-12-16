import { defineRpc } from "@getpaseo/plugin"
import { z } from "zod"
import { source } from "./native.ts"

const scope = z.union([z.literal("default"), z.uuid()])
const ticket = z.string().regex(/^[0-9a-f]{64}$/)
const expiresAt = z.int().positive()
const input = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("pair"), scope, endpoint: z.string().max(2048), account: z.string().max(256) }),
  z.strictObject({ action: z.literal("local"), scope }),
  z.strictObject({ action: z.enum(["check", "confirm", "cancel"]), scope, ticket }),
])
const output = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("canceled") }),
  z.strictObject({ state: z.literal("pairing"), ticket, code: z.string(), expiresAt }),
  z.strictObject({ state: z.literal("pending") }),
  z.strictObject({ state: z.literal("review"), ticket, source, expiresAt }),
  z.strictObject({ state: z.literal("local"), ticket, expiresAt }),
  z.strictObject({ state: z.literal("changed"), mode: z.enum(["connected", "standalone"]), scope }),
  z.strictObject({ state: z.literal("error"), message: z.string() }),
])
export const switchRpc = defineRpc({ name: "journal.switch", input, output })
export type SwitchRequest = z.infer<typeof input>
export type SwitchReply = z.infer<typeof output>

// Separate from journal.switch. Legacy tickets never enter the signed setup flow.
export const challengeLifetimeMs = 60_000
export const handoffLifetimeMs = 15 * 60_000
export const challenge = z.strictObject({ pluginInstance: z.uuid(), nonce: ticket, expiresAt })
export type Challenge = z.infer<typeof challenge>
export const challengeReply = z.strictObject({ state: z.literal("challenge"), challenge })
export const challengeProof = z.strictObject({
  action: z.literal("prove"), nonce: ticket, signature: z.string().regex(/^[a-f0-9]{128}$/),
})

// The server must also check origin(), import the point and match its own host and current scope.
const target = z.strictObject({
  serverId: z.string().min(1).max(256),
  localScope: scope,
  endpoint: z.string().max(2048).regex(/^https:\/\/[^\s/?#@]+$|^http:\/\/127\.0\.0\.1(:[0-9]+)?$/),
  account: z.string().min(1).max(256).refine(value => value === value.trim()),
  publicKey: z.string().regex(/^04[a-f0-9]{128}$/),
})
const verified = { accountId: source.shape.accountId, deviceId: source.shape.deviceId }
export const setupIntent = z.discriminatedUnion("action", [
  target.extend({ action: z.literal("pair") }),
  target.extend({ action: z.enum(["check", "cancel"]), ticket }),
  target.extend({ action: z.literal("confirm"), ticket, ...verified }),
])
export type SetupIntent = z.infer<typeof setupIntent>

export const firstSession = target.extend({
  ...verified, pluginInstance: challenge.shape.pluginInstance, scope: z.uuid(), session: z.uuid(), expiresAt,
}).refine(value => value.localScope !== value.scope)
export type FirstSession = z.infer<typeof firstSession>

const setupInput = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("challenge"), intent: setupIntent }),
  challengeProof,
])
const setupOutput = z.discriminatedUnion("state", [
  challengeReply,
  z.strictObject({ state: z.literal("pairing"), ticket, code: z.string().regex(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/), expiresAt }),
  z.strictObject({ state: z.literal("pending") }),
  z.strictObject({ state: z.literal("review"), ticket, source: source.extend({
    endpoint: target.shape.endpoint, account: target.shape.account,
  }), expiresAt }),
  z.strictObject({ state: z.literal("changed"), mode: z.literal("connected"), first: firstSession }),
  z.strictObject({ state: z.literal("canceled") }),
  z.strictObject({ state: z.literal("error"), reason: z.enum(["denied", "pending-work", "account-mismatch", "unavailable"]) }),
])
export const setupRpc = defineRpc({ name: "journal.setup", input: setupInput, output: setupOutput })
export type SetupRequest = z.infer<typeof setupInput>
export type SetupReply = z.infer<typeof setupOutput>

// Sign UTF-8 bytes. The verifier reconstructs these from the stored challenge and intent.
export function setupMessage(intent: SetupIntent, issued: Challenge) {
  const i = setupIntent.parse(intent)
  const c = challenge.parse(issued)
  return JSON.stringify([
    "paseo-matron/setup/v1", i.serverId, c.pluginInstance, i.localScope, i.endpoint, i.account,
    i.publicKey, i.action, i.action === "pair" ? null : i.ticket,
    i.action === "confirm" ? i.accountId : null, i.action === "confirm" ? i.deviceId : null,
    c.nonce, c.expiresAt,
  ])
}
