import { defineRpc } from "@getpaseo/plugin"
import { z } from "zod"
import { dashboard } from "./model.ts"

export const dashboardRpc = defineRpc({ name: "dashboard", input: z.strictObject({}), output: dashboard })
