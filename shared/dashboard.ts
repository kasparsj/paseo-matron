import { defineRpc } from "@getpaseo/plugin"
import { z } from "zod"
import { dashboard } from "./model.ts"

export const dashboardRpc = defineRpc({ name: "dashboard", input: z.strictObject({}), output: dashboard })

// No decision, action or scope is accepted from a Paseo client.
export const operatorRpc = defineRpc({
  name: "operator.execute",
  input: z.strictObject({ token: z.string().regex(/^[0-9a-f]{64}$/) }),
  output: z.null(),
})
