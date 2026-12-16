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
