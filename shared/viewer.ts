import { defineRpc } from "@getpaseo/plugin"
import { z } from "zod"
import { missionId, nativeView, projectId } from "./native.ts"
import { challenge, challengeProof, challengeReply, firstSession, type Challenge, type FirstSession } from "./switch.ts"

const scope = z.uuid()
const session = z.uuid()
const expiresAt = z.int().positive()
const proof = z.strictObject({
  scope, session, seq: z.int().positive(), signature: z.string().regex(/^[a-f0-9]{128}$/),
})
const input = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("start"), scope, publicKey: z.string().regex(/^04[a-f0-9]{128}$/) }),
  proof.extend({ action: z.enum(["claim", "projects", "logout"]) }),
  proof.extend({ action: z.literal("project"), id: projectId }),
  proof.extend({ action: z.literal("mission"), id: missionId }),
])
const output = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("pairing"), session, code: z.string(), expiresAt }),
  z.strictObject({ state: z.literal("pending") }),
  z.strictObject({ state: z.literal("denied") }),
  z.strictObject({ state: z.literal("closed") }),
  z.strictObject({ state: z.literal("ready"), view: nativeView }),
])
export const viewerRpc = defineRpc({ name: "viewer", input, output })
export type ViewerRequest = z.infer<typeof input>
export type ViewerReply = z.infer<typeof output>
export type SignedAction = Exclude<ViewerRequest["action"], "start">

export function message(scope: string, session: string, seq: number, action: SignedAction, id?: string) {
  return JSON.stringify(["paseo-matron/viewer/v1", scope, session, seq, action, id ?? null])
}

// Only a confirmed setup can reserve this session. No key or credential is accepted here.
const firstInput = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("challenge"), scope, session }),
  challengeProof,
])
const firstOutput = z.discriminatedUnion("state", [
  challengeReply,
  z.strictObject({ state: z.literal("denied") }),
  z.strictObject({ state: z.literal("ready"), view: nativeView.options[0] }),
])
export const firstViewerRpc = defineRpc({ name: "viewer.first", input: firstInput, output: firstOutput })
export type FirstViewerRequest = z.infer<typeof firstInput>
export type FirstViewerReply = z.infer<typeof firstOutput>

// This consumes sequence 1. Subsequent reads and logout use message() starting at 2.
export function firstMessage(first: FirstSession, issued: Challenge) {
  const f = firstSession.parse(first)
  const c = challenge.parse(issued)
  if (f.pluginInstance !== c.pluginInstance || c.expiresAt > f.expiresAt) throw Error("Invalid first challenge")
  return JSON.stringify([
    "paseo-matron/viewer/first/v1", f.serverId, f.pluginInstance, f.localScope, f.scope,
    f.endpoint, f.account, f.accountId, f.deviceId, f.publicKey, f.session, f.expiresAt,
    1, "projects", null, c.nonce, c.expiresAt,
  ])
}
