import { defineRpc } from "@getpaseo/plugin"
import { z } from "zod"
import { missionId, nativeView, projectId } from "./native.ts"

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
  z.strictObject({ state: z.literal("ready"), view: nativeView, expiresAt }),
])
export const viewerRpc = defineRpc({ name: "viewer", input, output })
export type ViewerRequest = z.infer<typeof input>
export type ViewerReply = z.infer<typeof output>
export type SignedAction = Exclude<ViewerRequest["action"], "start">

export function message(scope: string, session: string, seq: number, action: SignedAction, id?: string) {
  return JSON.stringify(["paseo-matron/viewer/v1", scope, session, seq, action, id ?? null])
}
