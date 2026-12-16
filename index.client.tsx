import type { PluginClientContext, PluginScreenProps, PluginSidebarItemProps, PluginSurfaceProps } from "@getpaseo/plugin/client"
import { SidebarRow } from "@getpaseo/plugin/client/ui"
import { createApproval } from "./client/approval.ts"
import { DashboardScreen } from "./client/dashboard.tsx"
import { JournalSettings } from "./client/journal-switch.tsx"

const screen = "dashboard"
const title = "Matron"

function DashboardItem({ currentScreen, openScreen }: PluginSidebarItemProps) {
  return (
    <SidebarRow
      icon="ClipboardList"
      active={currentScreen?.screenId === screen}
      onPress={() => openScreen({ screenId: screen })}
    />
  )
}

export default function contribute(client: PluginClientContext) {
  const approval = createApproval()
  const openDashboard = () => client.openScreen({ screenId: screen })
  const removeSettings = client.addSettingsScreen({
    id: "journal", title: "Journal", icon: "Database",
    Component: (props: PluginSurfaceProps) => <JournalSettings {...props} approval={approval} openDashboard={openDashboard} />,
  })
  const removeScreen = client.addScreen({
    id: screen, title, Component: (props: PluginScreenProps) => <DashboardScreen {...props} approval={approval} />,
  })
  const removeItem = client.addSidebarHeaderItem({ id: screen, title, Component: DashboardItem })
  return () => {
    approval.close()
    removeSettings()
    removeItem()
    removeScreen()
  }
}
