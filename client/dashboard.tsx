import {
  type PluginScreenProps,
  useHosts,
  useRpc,
} from "@getpaseo/plugin/client"
import { ExternalLink } from "@getpaseo/plugin/client/ui"
import { useQuery } from "@tanstack/react-query"
import { type ReactNode, useMemo, useState } from "react"
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native"
import { dashboardRpc } from "../shared/dashboard.ts"
import type { Project } from "../shared/model.ts"

type Mission = Project["missions"][number]
type Status = Mission["status"]
type Filter = "all" | Status | "questions"
type Navigation = PluginScreenProps["navigation"]
type Tone = "muted" | "active" | "warning" | "failure" | "success"

const states = ["ready", "active", "blocked", "done"] as const
const labels = {
  all: "All",
  ready: "Ready",
  active: "Active",
  blocked: "Blocked",
  done: "Done",
  questions: "Needs attention",
}
const tones: Record<Status, Tone> = {
  ready: "muted", active: "active", blocked: "warning", done: "success",
}
const checks = { pending: "Pending", passed: "Passed", failed: "Failed" }
const checkTones: Record<keyof typeof checks, Tone> = {
  pending: "muted", passed: "success", failed: "failure",
}
const answers = { approved: "Approved", denied: "Denied", revoked: "Revoked" }
const answerTones: Record<keyof typeof answers, Tone> = {
  approved: "success", denied: "failure", revoked: "failure",
}

function needsAttention(mission: Mission) {
  return mission.questions.length > 0 || mission.needsMergeDecision || mission.needsLaunchDecision
}

function formatTime(value: number | string) {
  const date = new Date(value)
  return Number.isNaN(date.valueOf()) ? String(value) : date.toLocaleString()
}

function useStyles(theme: PluginScreenProps["theme"], compact: boolean) {
  return useMemo(() => {
    const { colors } = theme
    return StyleSheet.create({
      screen: { flex: 1, backgroundColor: colors.surface0 },
      content: { width: "100%", maxWidth: 1056, alignSelf: "center", padding: compact ? 16 : 28, gap: 20 },
      toolbar: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12 },
      title: { color: colors.foreground, fontSize: 24, fontWeight: "700" },
      description: { color: colors.foregroundMuted, fontSize: 13, flexShrink: 1 },
      button: { minHeight: 40, justifyContent: "center", paddingHorizontal: 13, borderRadius: 8, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface1 },
      filters: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
      filter: { minHeight: 38, justifyContent: "center", paddingHorizontal: 11, borderRadius: 8, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface2 },
      selected: { backgroundColor: colors.accent, borderColor: colors.accent },
      selectedText: { color: colors.accentForeground },
      pressed: { opacity: 0.75 },
      statusBox: { backgroundColor: colors.surface1, borderRadius: 8, borderWidth: 1, borderColor: colors.border, padding: 14, gap: 5 },
      warningBox: { borderLeftColor: colors.statusWarning, borderLeftWidth: 3 },
      project: { gap: 12 },
      projectHeader: { gap: 6 },
      projectTitle: { color: colors.foreground, fontSize: 20, fontWeight: "700" },
      card: { backgroundColor: colors.surface1, borderColor: colors.border, borderWidth: 1, borderRadius: 10, padding: compact ? 12 : 16, gap: 12 },
      cardTitle: { color: colors.foreground, fontSize: 17, fontWeight: "600", flexShrink: 1 },
      columns: { flexDirection: compact ? "column" : "row", gap: compact ? 12 : 24 },
      column: { flex: compact ? undefined : 1, minWidth: 0, gap: 10 },
      group: { gap: 4 },
      sectionTitle: { color: colors.foreground, fontSize: 13, fontWeight: "600" },
      copy: { color: colors.foreground, fontSize: 14, flexShrink: 1 },
      link: { color: colors.foreground, fontSize: 14, textDecorationLine: "underline", flexShrink: 1 },
      tone: { fontSize: 13, fontWeight: "600" },
      pill: { backgroundColor: colors.surface2, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, alignSelf: "flex-start" },
      row: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", gap: 8 },
      divider: { borderTopWidth: 1, borderColor: colors.border, paddingTop: 10 },
      muted: { color: colors.foregroundMuted },
      active: { color: colors.foreground },
      warning: { color: colors.statusWarning },
      failure: { color: colors.statusDanger },
      success: { color: colors.statusSuccess },
    })
  }, [theme, compact])
}

type Styles = ReturnType<typeof useStyles>

function Group({ label, children, styles }: { label: string; children: ReactNode; styles: Styles }) {
  return (
    <View style={styles.group}>
      <Text style={styles.sectionTitle}>{label}</Text>
      {children}
    </View>
  )
}

function AgentAddress({
  address, navigation, styles,
}: { address: Project["returnTo"]; navigation: Navigation; styles: Styles }) {
  return (
    <View style={styles.group}>
      <Text
        selectable
        accessibilityRole={navigation ? "link" : undefined}
        onPress={navigation ? () => navigation.openAgent({ agentId: address.agentId, serverId: address.serverId }) : undefined}
        style={navigation ? styles.link : styles.copy}
      >
        {address.agentId}
      </Text>
      <Text selectable style={styles.description}>{address.serverId} / {address.workspaceId}</Text>
    </View>
  )
}

function Decisions({ mission, styles }: { mission: Mission; styles: Styles }) {
  const latest = new Map<string, Mission["decisions"][number]>()
  for (const decision of mission.decisions) {
    const scope = decision.scope
    if (decision.revision !== mission.planRevision) continue
    if (scope.kind === "merge") {
      const pr = mission.pr
      if (pr && scope.pr.repository === pr.repository && scope.pr.number === pr.number
        && scope.pr.head === pr.head && scope.pr.base === pr.base) latest.set("Merge approval", decision)
    } else {
      const target = mission.target
      if (scope.target.serverId === target.serverId && scope.target.workspaceId === target.workspaceId
        && scope.target.runtime === target.runtime && scope.target.task === target.task) {
        latest.set(scope.role === "worker" ? "Worker launch approval" : "Reviewer launch approval", decision)
      }
    }
  }

  return (
    <Group label="Decisions" styles={styles}>
      {mission.pr && !latest.has("Merge approval") && (
        <Text style={[styles.tone, styles.warning]}>Merge approval pending</Text>
      )}
      {mission.launchRequired && !latest.has("Worker launch approval") && (
        <Text style={[styles.tone, styles.warning]}>Worker launch approval pending</Text>
      )}
      {Array.from(latest, ([label, decision]) => (
        <View key={label} style={styles.group}>
          <View style={styles.row}>
            <Text style={styles.copy}>{label}</Text>
            <Text style={[styles.tone, styles[answerTones[decision.answer]]]}>{answers[decision.answer]}</Text>
          </View>
          <Text style={styles.description}>{decision.source === "fixture" ? "Fixture" : "Operator"} decision · {formatTime(decision.time)}</Text>
        </View>
      ))}
      {mission.pr && (
        <Text style={styles.description}>
          {mission.pr.repository} #{mission.pr.number} into {mission.pr.base}
          {mission.mergeVerified ? " · Merge verified" : " · Awaiting verified merge"}
        </Text>
      )}
    </Group>
  )
}

function MissionCard({ mission, navigation, styles }: { mission: Mission; navigation: Navigation; styles: Styles }) {
  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <Text accessibilityRole="header" style={styles.cardTitle}>{mission.title}</Text>
        <View style={styles.pill}>
          <Text style={[styles.tone, styles[tones[mission.status]]]}>{labels[mission.status]}</Text>
        </View>
      </View>
      <View style={styles.columns}>
        <View style={styles.column}>
          <Group label="Next action" styles={styles}>
            <Text style={styles.copy}>{mission.next}</Text>
          </Group>
          {mission.reasons.length > 0 && (
            <Group label="Blockers" styles={styles}>
              {mission.reasons.map((reason, index) => (
                <Text key={index} style={[styles.copy, styles.warning]}>{reason}</Text>
              ))}
            </Group>
          )}
          {mission.questions.length > 0 && (
            <Group label="Open questions" styles={styles}>
              {mission.questions.map((question, index) => <Text key={index} style={styles.copy}>{question}</Text>)}
            </Group>
          )}
          {mission.pr || mission.launchRequired || mission.decisions.length > 0 ? (
            <Decisions mission={mission} styles={styles} />
          ) : null}
        </View>
        <View style={styles.column}>
          <Group label="Worker" styles={styles}>
            {mission.owner ? <AgentAddress address={mission.owner} navigation={navigation} styles={styles} /> : (
              <Text style={styles.description}>Unassigned · {mission.target.serverId} / {mission.target.workspaceId}</Text>
            )}
          </Group>
          {(mission.reviewer || mission.reviewRequired) && (
            <Group label="Reviewer" styles={styles}>
              {mission.reviewer ? <AgentAddress address={mission.reviewer} navigation={navigation} styles={styles} /> : (
                <Text style={styles.description}>Unassigned</Text>
              )}
            </Group>
          )}
          <Group label="Acceptance checks" styles={styles}>
            {mission.checks.map(check => (
              <View key={check.key} style={styles.row}>
                <Text style={styles.copy}>{check.title}</Text>
                <Text style={[styles.tone, styles[checkTones[check.result]]]}>{checks[check.result]}</Text>
              </View>
            ))}
          </Group>
          {(["tasks", "milestones"] as const).map(field => mission[field].length > 0 && (
            <Group key={field} label={field === "tasks" ? "Tasks" : "Milestones"} styles={styles}>
              {mission[field].map(item => (
                <View key={item.title} style={styles.row}>
                  <Text style={styles.copy}>{item.title}</Text>
                  <Text style={[styles.tone, item.done ? styles.success : styles.muted]}>{item.done ? "Done" : "Open"}</Text>
                </View>
              ))}
            </Group>
          ))}
        </View>
      </View>
      {mission.evidence.length > 0 && (
        <View style={styles.divider}>
          <Group label="Evidence" styles={styles}>
            {mission.evidence.map((entry, index) => (
              <View key={index} style={styles.group}>
                <ExternalLink href={entry.link}>
                  <Text style={styles.link}>{entry.summary}</Text>
                </ExternalLink>
                <Text selectable style={styles.description}>{entry.link}</Text>
              </View>
            ))}
          </Group>
        </View>
      )}
    </View>
  )
}

export function DashboardScreen({ host, layout, navigation, theme }: PluginScreenProps) {
  const styles = useStyles(theme, layout.compact)
  const [filter, setFilter] = useState<Filter>("all")
  const readDashboard = useRpc(dashboardRpc)
  const hostStatus = useHosts().find(candidate => candidate.serverId === host.id)?.status
  const unavailable = hostStatus !== undefined && hostStatus !== "online"
  const query = useQuery({
    queryKey: ["journal-dashboard", host.id],
    queryFn: () => readDashboard({}),
    enabled: !unavailable,
    networkMode: "always",
    retry: false,
    refetchInterval: 15000,
  })

  const stale = unavailable || query.isError
  const projects = query.data?.projects ?? []
  const allMissions = projects.flatMap(project => project.missions)
  const filters = ["all", ...states, "questions"] as const
  const visible = projects.map(project => ({
    ...project,
    missions: project.missions.filter(mission => filter === "all" || (
      filter === "questions" ? needsAttention(mission) : mission.status === filter
    )),
  })).filter(project => filter === "all" || project.missions.length > 0)

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View style={styles.toolbar}>
        <View style={styles.group}>
          <Text accessibilityRole="header" style={styles.title}>Project dashboard</Text>
          <Text style={styles.description}>
            {host.label} · {query.dataUpdatedAt ? "Last refresh " + formatTime(query.dataUpdatedAt) : "No refresh yet"}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: unavailable || query.isFetching }}
          disabled={unavailable || query.isFetching}
          onPress={() => { void query.refetch() }}
          style={({ pressed }) => [styles.button, (pressed || unavailable || query.isFetching) && styles.pressed]}
        >
          <Text style={styles.copy}>{query.isFetching ? "Refreshing…" : "Refresh"}</Text>
        </Pressable>
      </View>

      {stale && (
        <View style={[styles.statusBox, styles.warningBox]} accessibilityRole="alert">
          <Text style={[styles.sectionTitle, styles.warning]}>
            {query.data ? "Showing stale Journal data" : "Journal unavailable"}
          </Text>
          <Text style={styles.description}>
            {unavailable ? "Reconnect to the selected host to refresh." : "Journal data could not be refreshed. Try again."}
          </Text>
        </View>
      )}

      {query.data ? (
        <View style={styles.filters}>
          {filters.map(value => {
            const count = value === "all" ? allMissions.length : allMissions.filter(mission => (
              value === "questions" ? needsAttention(mission) : mission.status === value
            )).length
            return (
              <Pressable
                key={value}
                accessibilityRole="button"
                accessibilityState={{ selected: filter === value }}
                onPress={() => setFilter(value)}
                style={({ pressed }) => [styles.filter, filter === value && styles.selected, pressed && styles.pressed]}
              >
                <Text style={[styles.copy, filter === value && styles.selectedText]}>{labels[value]} · {count}</Text>
              </Pressable>
            )
          })}
        </View>
      ) : !stale && <Text style={styles.description}>Loading Journal…</Text>}

      {query.data && visible.length === 0 && (
        <View style={styles.statusBox}>
          <Text style={styles.copy}>{projects.length ? "No missions match this view." : "No projects recorded yet."}</Text>
        </View>
      )}
      {visible.map(project => (
        <View key={project.id} style={styles.project}>
          <View style={styles.projectHeader}>
            <Text accessibilityRole="header" style={styles.projectTitle}>{project.title}</Text>
            <Text style={styles.copy}>{project.goal}</Text>
            <View style={styles.columns}>
              <View style={styles.column}>
                <Group label="Coordinator" styles={styles}>
                  <AgentAddress address={project.coordinator} navigation={navigation} styles={styles} />
                </Group>
              </View>
              <View style={styles.column}>
                <Group label="Report back to" styles={styles}>
                  <AgentAddress address={project.returnTo} navigation={navigation} styles={styles} />
                </Group>
              </View>
            </View>
          </View>
          {project.missions.map(mission => (
            <MissionCard key={mission.id} mission={mission} navigation={navigation} styles={styles} />
          ))}
          {project.missions.length === 0 && <Text style={styles.description}>No missions recorded yet.</Text>}
        </View>
      ))}
    </ScrollView>
  )
}
