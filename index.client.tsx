import type { PluginClientContext, PluginSidebarItemProps } from "@getpaseo/plugin/client"
import { SidebarRow } from "@getpaseo/plugin/client/ui"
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
  const removeSettings = client.addSettingsScreen({
    id: "journal", title: "Journal", icon: "Database", Component: JournalSettings,
  })
  const removeScreen = client.addScreen({ id: screen, title, Component: DashboardScreen })
  const removeItem = client.addSidebarHeaderItem({ id: screen, title, Component: DashboardItem })
  return () => {
    removeSettings()
    removeItem()
    removeScreen()
  }
}
