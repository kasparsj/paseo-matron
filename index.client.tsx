import type { PluginClientContext, PluginScreenProps, PluginSidebarItemProps, PluginSurfaceProps } from "@getpaseo/plugin/client"
import { SidebarRow } from "@getpaseo/plugin/client/ui"
import { createApproval } from "./client/approval.ts"
import { DashboardScreen } from "./client/dashboard.tsx"
import { JournalSettings } from "./client/journal-switch.tsx"
import { createWorkspaceNavigation } from "./client/workspace.ts"

const screen = "dashboard"
const title = "Matron"

export default function contribute(client: PluginClientContext) {
  const approval = createApproval()
  const workspaceNavigation = createWorkspaceNavigation(approval)
  const openDashboard = () => {
    workspaceNavigation.clear()
    client.openScreen({ screenId: screen })
  }
  const removeSettings = client.addSettingsScreen({
    id: "journal", title: "Journal", icon: "Database",
    Component: (props: PluginSurfaceProps) => <JournalSettings {...props} approval={approval} openDashboard={openDashboard} />,
  })
  const removeScreen = client.addScreen({
    id: screen, title,
    Component: (props: PluginScreenProps) => <DashboardScreen {...props} approval={approval} workspaceNavigation={workspaceNavigation} />,
  })
  const removeItem = client.addSidebarHeaderItem({
    id: screen, title,
    Component: ({ currentScreen, openScreen }: PluginSidebarItemProps) => (
      <SidebarRow
        icon="ClipboardList"
        active={currentScreen?.screenId === screen}
        onPress={() => {
          workspaceNavigation.clear()
          openScreen({ screenId: screen })
        }}
      />
    ),
  })
  const removeWorkspaceCommand = client.addCommandCenterItem?.({
    id: "open-matron-workspace",
    title: "Open Matron for this workspace",
    icon: "ClipboardList",
    context: "workspace",
    onSelect: ({ workspace, openScreen }) => openScreen({ screenId: screen, params: workspaceNavigation.request(workspace) }),
  })
  return () => {
    workspaceNavigation.clear()
    approval.close()
    removeWorkspaceCommand?.()
    removeSettings()
    removeItem()
    removeScreen()
  }
}
