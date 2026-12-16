import { defineRpc } from "@getpaseo/plugin"
import { z } from "zod"
import { dashboard } from "./model.ts"

const scope = z.string().min(1)
const standalone = z.strictObject({ mode: z.literal("standalone"), scope })
const denied = z.strictObject({ mode: z.literal("connected"), scope, state: z.literal("denied") })

// Only the local schema can carry records over RPC. A scope separates caches, never authorizes a viewer.
export const dashboardRpc = defineRpc({
  name: "dashboard",
  input: z.strictObject({ scopeOnly: z.literal(true).optional(), scope: scope.optional() }),
  output: z.union([standalone.extend(dashboard.shape), standalone, denied]),
})

// No decision, action or scope is accepted from a Paseo client.
export const operatorRpc = defineRpc({
  name: "operator.execute",
  input: z.strictObject({ token: z.string().regex(/^[0-9a-f]{64}$/) }),
  output: z.null(),
})
