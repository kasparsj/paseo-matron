// Test-only host adapter. Keep the real screen mounted when a command changes params.
import { useState } from "react"
import { Pressable, Text, View } from "react-native"
import { type PluginClientContext, type PluginScreenProps, type PluginWorkspaceCommandContext, useWorkspace, useWorkspaces } from "@getpaseo/plugin/client"

type Command = PluginWorkspaceCommandContext
function Invoke({ id, run }: { id: string, run: (workspace: Command["workspace"]) => void }) {
  const workspace = useWorkspace(id)
  if (!workspace) return null
  return <Pressable accessibilityRole="button" onPress={() => run(workspace)}><Text>Invoke {workspace.title}</Text></Pressable>
}

export function mounted(client: PluginClientContext): PluginClientContext {
  let select: (context: Command) => void
  return {
    ...client,
    addCommandCenterItem(item) {
      if (item.context === "workspace") select = item.onSelect
      return client.addCommandCenterItem(item)
    },
    addScreen(screen) {
      return client.addScreen({ ...screen, Component(props: PluginScreenProps) {
        const [mount] = useState(() => crypto.randomUUID())
        const [params, setParams] = useState(props.params)
        const workspaces = useWorkspaces()
        return <>
          <View style={{ flexDirection: "row", gap: 12 }}>
            <Text>Mount {mount}</Text>
            {workspaces.map(ref => <Invoke key={ref.key} id={ref.id} run={workspace =>
              select({ workspace, openScreen: input => setParams(input.params ?? {}) } as Command)} />)}
            <Pressable accessibilityRole="button" onPress={() => setParams(props.params)}><Text>Replay</Text></Pressable>
          </View>
          <screen.Component {...props} params={params} />
        </>
      } })
    },
  }
}
