import {
  type PluginScreenProps,
  usePaseo,
  useRpc,
  useWorkspace,
} from "@getpaseo/plugin/client"
import { ExternalLink, ScrollView } from "@getpaseo/plugin/client/ui"
import { useQuery } from "@tanstack/react-query"
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import { Pressable, StyleSheet, Text, View } from "react-native"
import { dashboardRpc } from "../shared/dashboard.ts"
import { firstViewerRpc, viewerRpc } from "../shared/viewer.ts"
import { createViewer } from "./proof.ts"
import { firstProjects, logout, sameSource, type Approval, type DashboardSession } from "./approval.ts"
import { JournalSwitch, useSelection } from "./journal-switch.tsx"
import { matchesWorkspace, type Destination, type WorkspaceNavigation, type WorkspaceRequest } from "./workspace.ts"
import type { NativeView } from "../shared/native.ts"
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
const pullRequestStates = {
  open: "Open", closed: "Closed without merge", merged: "Merge verified", unknown: "Unknown",
}
const creationStates = {
  pending: "Pending", bound: "Bound", uncertain: "Uncertain", failed: "Failed",
}
const deliveryStates = {
  pending: "Pending", received: "Received", uncertain: "Uncertain", failed: "Failed",
}
const turnOutcomes = { completed: "Completed", canceled: "Canceled", failed: "Failed" }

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
      heading: { gap: 4, minWidth: 0, maxWidth: "100%", flexShrink: 1 },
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

function DecisionStatus({ label, decision, styles }: {
  label: string
  decision?: Mission["decisions"][number]
  styles: Styles
}) {
  return (
    <View style={styles.group}>
      <View style={styles.row}>
        <Text style={styles.copy}>{label}</Text>
        <Text style={[styles.tone, styles[decision ? answerTones[decision.answer] : "muted"]]}>
          {decision ? answers[decision.answer] : "No operator decision"}
        </Text>
      </View>
      {decision && <Text style={styles.description}>Operator decision · {formatTime(decision.time)}</Text>}
    </View>
  )
}

function LaunchScope({ mission, styles }: { mission: Mission; styles: Styles }) {
  const { target } = mission
  function latest(role: "worker" | "reviewer") {
    return mission.decisions.findLast(decision => {
      const { scope } = decision
      return decision.source === "operator" && decision.revision === mission.planRevision
        && scope.kind === "launch" && scope.role === role
        && scope.target.serverId === target.serverId && scope.target.workspaceId === target.workspaceId
        && scope.target.runtime === target.runtime && scope.target.task === target.task
    })
  }
  const reviewer = latest("reviewer")
  return (
    <Group label="Launch scope" styles={styles}>
      <Text selectable style={styles.copy}>{target.task}</Text>
      <Text selectable style={styles.description}>Runtime {target.runtime}</Text>
      <Text selectable style={styles.description}>Host {target.serverId}</Text>
      <Text selectable style={styles.description}>Workspace {target.workspaceId}</Text>
      <DecisionStatus label="Worker launch approval" decision={latest("worker")} styles={styles} />
      {(mission.reviewRequired || mission.reviewer || reviewer) && (
        <DecisionStatus label="Reviewer launch approval" decision={reviewer} styles={styles} />
      )}
    </Group>
  )
}

function PullRequestStatus({ mission, styles }: { mission: Mission; styles: Styles }) {
  const pr = mission.pr
  if (!pr) return null
  const matches = (scope: NonNullable<Mission["pr"]>) =>
    scope.repository === pr.repository && scope.number === pr.number
    && scope.head === pr.head && scope.base === pr.base
  const decision = mission.decisions.findLast(decision => decision.source === "operator"
    && decision.revision === mission.planRevision && decision.scope.kind === "merge" && matches(decision.scope.pr))
  const last = mission.observations.at(-1)
  const observation = last?.source === "github" && matches(last.pr) ? last : undefined
  return (
    <Group label="Pull request" styles={styles}>
      <Text selectable style={styles.copy}>{pr.repository} #{pr.number} into {pr.base}</Text>
      <Text selectable style={styles.description}>Expected head {pr.head}</Text>
      <DecisionStatus label="Merge approval" decision={decision} styles={styles} />
      {mission.checkingPr ? (
        <Text style={[styles.tone, styles.warning]}>Checking GitHub</Text>
      ) : observation ? (
        <>
          <Text style={styles.copy}>GitHub · {pullRequestStates[observation.state]}</Text>
          <Text style={styles.description}>Checked {formatTime(observation.time)}</Text>
          {observation.mergeCommit && (
            <Text selectable style={styles.description}>Merge commit {observation.mergeCommit}</Text>
          )}
        </>
      ) : <Text style={styles.description}>No GitHub check recorded for this scope</Text>}
      <Text style={styles.description}>{mission.mergeVerified ? "Approved merge verified" : "Approved merge still required"}</Text>
    </Group>
  )
}

function DispatchStatus({ mission, styles }: { mission: Mission; styles: Styles }) {
  const attempt = mission.attempts.findLast(value => value.dispatch)
  const dispatch = attempt?.dispatch
  if (!attempt || !dispatch) return null
  const uncertain = attempt.creation === "uncertain" || attempt.delivery === "uncertain"
  return (
    <Group label="Last managed attempt" styles={styles}>
      <Text selectable style={styles.description}>Attempt {attempt.id} · Plan revision {attempt.planRevision}</Text>
      <Text selectable style={styles.description}>
        {attempt.agentId ? "Bound worker " + attempt.agentId : "Expected worker " + dispatch.expectedAgentId}
      </Text>
      <Text style={styles.copy}>Creation · {creationStates[attempt.creation]}</Text>
      <Text style={styles.copy}>Opening task · {deliveryStates[attempt.delivery]}</Text>
      {dispatch.accepted && <Text style={styles.description}>Paseo acknowledged the send</Text>}
      {dispatch.messageId && <Text selectable style={styles.description}>Message {dispatch.messageId}</Text>}
      <Text style={styles.copy}>Turn outcome · {dispatch.outcome ? turnOutcomes[dispatch.outcome] : "Not observed"}</Text>
      {dispatch.turnId && <Text selectable style={styles.description}>Turn {dispatch.turnId}</Text>}
      {dispatch.waiting && <Text style={[styles.tone, styles.warning]}>{dispatch.waiting}</Text>}
      {uncertain && (
        <Text style={[styles.tone, styles.warning]}>Inspect the saved attempt with the operator CLI before taking further action.</Text>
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
      <View style={styles.group}>
        <Text selectable style={styles.description}>
          Mission #{mission.num} · Plan revision {mission.planRevision} · Mission revision {mission.revision}
        </Text>
        <Text selectable style={styles.description}>{mission.id}</Text>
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
          <LaunchScope mission={mission} styles={styles} />
          <PullRequestStatus mission={mission} styles={styles} />
        </View>
        <View style={styles.column}>
          <Group label="Worker" styles={styles}>
            {mission.owner ? <AgentAddress address={mission.owner} navigation={navigation} styles={styles} /> : (
              <Text style={styles.description}>Unassigned</Text>
            )}
          </Group>
          {(mission.reviewer || mission.reviewRequired) && (
            <Group label="Reviewer" styles={styles}>
              {mission.reviewer ? <AgentAddress address={mission.reviewer} navigation={navigation} styles={styles} /> : (
                <Text style={styles.description}>Unassigned</Text>
              )}
            </Group>
          )}
          <DispatchStatus mission={mission} styles={styles} />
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

type NativeState =
  | { state: "denied" | "unavailable", message?: string }
  | { state: "opening", expiresAt?: number }
  | { state: "pairing", code: string, expiresAt: number, pending: boolean }
  | { state: "ready" | "stale", view: NativeView }

type Target =
  | { action: "claim" | "projects", id?: never }
  | { action: "project", id: string }
  | { action: "mission", id: string }
type NativeControls = {
  authorize?: () => void, logout?: () => void, signedIn: boolean, hostDevice?: boolean,
  navigate?: (target: Target, projectId?: string) => void,
}

function currentTarget(view: NativeView): Target {
  if (view.kind === "project") return { action: "project", id: view.project.id }
  if (view.kind === "mission") return { action: "mission", id: view.mission.id }
  return { action: "projects" }
}

function matchesTarget(view: NativeView, target: Target) {
  if (view.kind !== target.action) return false
  if (view.kind === "project") return (view.mergedFrom?.id ?? view.project.id) === target.id
  if (view.kind === "mission") return view.mission.id === target.id
  return true
}

const expired = "Your approval expired. Authorize again to continue."
const hostWarning = "Revoking the host device in Matron blocks access for everyone on this host."
const rerunWorkspaceCommand = "Run Open Matron for this workspace again once the dashboard is unlocked."
type DashboardEntry = { version: number, lookup?: string }

type ProjectView = Extract<NativeView, { kind: "project" }>
type MissionView = Extract<NativeView, { kind: "mission" }>
type VerifiedDestination = {
  destination: Destination, project: ProjectView["project"], mission?: MissionView["mission"],
}
type Presentation = {
  entry: DashboardEntry, workspace?: WorkspaceRequest, selection?: VerifiedDestination,
  offer?: boolean, confirming?: boolean, notice?: string,
}
type DashboardAction = Target
  | { action: "workspace", offer: boolean }
  | { action: "destination", destination: Destination, mode: "select" | "review" | "save" | "open" }

const missingDestination = "That destination changed or is no longer visible. Choose another project or mission."
const accessDenied = "Matron could not verify access. Authorize again to continue."

function sameDestination(a: Destination | undefined, b: Destination) {
  return a?.projectId === b.projectId && a.missionId === b.missionId
}

function WorkspaceContext({ request, hostLabel, styles, show, discard }: {
  request: WorkspaceRequest, hostLabel: string, styles: Styles, show: boolean,
  discard: (request: WorkspaceRequest) => void,
}) {
  const workspace = useWorkspace(request.ref)
  const matches = workspace?.hostId === request.ref.hostId && matchesWorkspace(request, workspace)
  useLayoutEffect(() => {
    if (!matches) discard(request)
  }, [matches, request, discard])

  if (!show || !matches || !workspace) return null
  return <Text style={styles.description}>
    {hostLabel} · {workspace.projectDisplayName} · {workspace.title ?? workspace.name} ({workspace.id.slice(-8)})
  </Text>
}

function ShortcutControls({ presentation, styles, busy, replacing, suggestion, pair, submit, forget, cancel }: {
  presentation: Presentation, styles: Styles, busy: boolean, replacing: boolean, suggestion: boolean, pair: boolean,
  submit: (action: DashboardAction) => void, forget: (kind: "project" | "mission") => void, cancel: () => void,
}) {
  const { selection, offer, confirming, notice } = presentation
  const button = (label: string, action: () => void) => (
    <Pressable key={label} accessibilityRole="button" disabled={busy} onPress={action} style={styles.button}>
      <Text style={styles.copy}>{label}</Text>
    </Pressable>
  )
  const destination = selection?.destination
  const choose = (mode: "review" | "save" | "open") => {
    if (destination) submit({ action: "destination", destination, mode })
  }
  return <View style={styles.statusBox}>
    <Text style={styles.description}>Shortcuts expire when you sign out or reload.</Text>
    {notice && <Text accessibilityRole="alert" style={styles.copy}>{notice}</Text>}
    {selection && (offer || confirming) && <>
      <Text style={styles.sectionTitle}>{offer ? (selection.mission ? "Saved workspace mission" : "Suggested project") : "Remember this destination"}</Text>
      <Text style={styles.copy}>Project #{selection.project.num} · {selection.project.title} · {selection.project.state}</Text>
      {selection.mission && <Text style={styles.copy}>
        Mission #{selection.mission.num} · {selection.mission.title} · {selection.mission.state}
      </Text>}
    </>}
    <View style={styles.filters}>
      {offer && <>
        {button("Open", () => choose("open"))}
        {button("Choose another", () => submit({ action: "workspace", offer: false }))}
      </>}
      {confirming && <>
        {button(replacing ? "Replace" : "Save", () => choose("save"))}
        {button("Cancel", cancel)}
      </>}
      {selection && !offer && !confirming && button(selection.mission
        ? "Remember mission for this workspace" : "Remember project for this session", () => choose("review"))}
      {!confirming && suggestion && button("Forget project suggestion", () => forget("project"))}
      {!confirming && pair && button("Forget workspace mission", () => forget("mission"))}
    </View>
  </View>
}

function ConnectedDashboard({ theme, layout, scope, host, approval, journalSwitch, entry, workspaceEntry,
  navigationVersion, discardWorkspace }: Pick<PluginScreenProps, "theme" | "layout" | "host"> & {
  scope: string, approval: Approval, journalSwitch: ReactNode, entry: DashboardEntry,
  workspaceEntry?: WorkspaceRequest | "locked", navigationVersion: WorkspaceNavigation["version"],
  discardWorkspace: (request?: WorkspaceRequest) => void,
}) {
  const serverId = host.id
  const styles = useStyles(theme, layout.compact)
  const paseo = usePaseo()
  const request = useRpc(viewerRpc)
  const first = useRpc(firstViewerRpc)
  const read = useRpc(dashboardRpc)
  const [result, setResult] = useState<NativeState & { presentation?: Presentation }>({ state: "denied" })
  const [busy, setBusy] = useState(false)
  const active = useRef<object | null>(null)
  const inFlight = useRef(false)
  const session = useRef<DashboardSession | null>(null)
  const workspace = workspaceEntry === "locked" ? undefined : workspaceEntry
  const latest = useRef({ entry, workspace })
  const discarded = useRef(new WeakSet<WorkspaceRequest>())
  const [failedEntry, setFailedEntry] = useState<DashboardEntry>()
  useLayoutEffect(() => { latest.current = { entry, workspace } }, [entry, workspace])
  const dropWorkspace = useCallback((context: WorkspaceRequest, observedMismatch = true) => {
    discarded.current.add(context)
    if (observedMismatch && approval.marker(serverId) === context.marker) {
      session.current?.shortcuts?.forget(context, "mission")
    }
    discardWorkspace(context)
  }, [approval, serverId, discardWorkspace])

  const close = useCallback(() => {
    const current = session.current
    session.current = null
    inFlight.current = false
    if (!current) return
    approval.invalidate(current)
    if (current.expiresAt !== undefined && current.expiresAt <= Date.now()) return
    void logout(current, scope, request).catch(() => {})
  }, [approval, scope, request])

  const clear = useCallback((message?: string) => {
    close()
    discardWorkspace()
    setFailedEntry(undefined)
    setBusy(false)
    setResult({ state: "denied", message })
  }, [close, discardWorkspace])

  async function authorize() {
    const mounted = active.current
    if (!mounted || inFlight.current || session.current || approval.marker(serverId)) return
    const live = () => active.current === mounted
    inFlight.current = true
    setBusy(true)
    try {
      let viewer
      try {
        viewer = await createViewer()
      } catch {
        if (live()) setResult({
          state: "unavailable", message: "This Paseo client does not support secure dashboard authorization.",
        })
        return
      }
      if (!live()) return
      const response = await request({ scope, action: "start", publicKey: viewer.publicKey })
      if (!live()) return
      if (response.state !== "pairing" || response.expiresAt <= Date.now()) {
        clear("Matron could not start authorization. Try again.")
        return
      }
      session.current = { viewer, id: response.session, seq: 0, expiresAt: response.expiresAt }
      setResult({ state: "pairing", code: response.code, expiresAt: response.expiresAt, pending: false })
    } catch {
      if (live()) clear("Matron could not start authorization. Try again.")
    } finally {
      if (live()) {
        inFlight.current = false
        setBusy(false)
      }
    }
  }

  const submit = useCallback(async (intent: DashboardAction, expected?: Pick<Presentation, "entry" | "workspace">) => {
    const current = session.current
    const mounted = active.current
    const requested = latest.current
    const context = requested.workspace
    if (expected && (expected.entry !== requested.entry || expected.workspace !== context)) return
    const claiming = intent.action === "claim"
    const sameSession = () => active.current === mounted && session.current === current
    const live = () => sameSession() && (claiming || (!!current?.source &&
      requested === latest.current && requested.entry.version === navigationVersion() &&
      (!context || (!discarded.current.has(context) && approval.marker(serverId) === context.marker))))
    if (!mounted || !current || inFlight.current || !live()) return
    if (current.expiresAt !== undefined && current.expiresAt <= Date.now()) return clear(expired)

    inFlight.current = true
    setBusy(true)
    let done!: () => void
    current.reading = new Promise<void>(resolve => { done = resolve })
    const finish = (view: NativeView, selection: Omit<Presentation, "entry" | "workspace"> = {}) => {
      if (!live()) return
      setResult({ state: "ready", view, presentation: { entry: latest.current.entry, workspace: context, ...selection } })
    }
    const signed = async (target: Target) => {
      if (!live()) return
      const { action, id } = target
      const seq = current.seq + 1
      const signature = await current.viewer.sign(scope, current.id, seq, action, id)
      if (!live()) return
      if (current.expiresAt !== undefined && current.expiresAt <= Date.now()) {
        clear(expired)
        return
      }
      current.seq = seq
      const response = await request({ ...target, scope, session: current.id, seq, signature })
      if (!(response.state === "pending" && claiming) && (response.state !== "ready" || response.view.scope !== scope ||
        (claiming ? response.view.kind !== "projects" : !current.source ||
          !sameSource(response.view.source, current.source) || !matchesTarget(response.view, target)))) {
        // A failed read must also lock a session parked during navigation.
        throw Error(accessDenied)
      }
      if (!live()) return
      if (current.expiresAt !== undefined && current.expiresAt <= Date.now()) {
        clear(expired)
        return
      }
      return response
    }
    const getView = async (target: Target) => {
      const response = await signed(target)
      return response?.state === "ready" ? response.view : undefined
    }
    const verifyWorkspace = async (workspace: WorkspaceRequest) => {
      if (workspace.ref.hostId !== serverId) {
        dropWorkspace(workspace)
        return false
      }
      let snapshot
      try {
        snapshot = await paseo.workspaces.ref(workspace.ref).refresh()
      } catch {
        if (live()) {
          setFailedEntry(requested.entry)
          dropWorkspace(workspace, false)
        }
        return false
      }
      if (!live()) return false
      if (!matchesWorkspace(workspace, snapshot)) {
        dropWorkspace(workspace)
        return false
      }
      return true
    }

    try {
      if (claiming) {
        const response = await signed(intent)
        if (!live()) return
        if (response?.state === "pending") {
          setResult(previous => previous.state === "pairing" ? { ...previous, pending: true } : previous)
        } else if (response?.state === "ready") {
          current.source = response.view.source
          current.expiresAt = undefined
          if (!approval.activate(serverId, scope, current)) return clear()
          finish(response.view)
        }
        return
      }

      const shortcuts = current.shortcuts
      if (!context || !shortcuts) {
        if (intent.action === "destination" || intent.action === "workspace") return
        const view = await getView(intent)
        if (view?.kind === "projects" && live()) shortcuts?.prune(view.projects.map(project => project.id))
        if (view) finish(view)
        return
      }

      if (!await verifyWorkspace(context) || !live()) return
      const offering = intent.action === "workspace" && intent.offer
      const destination = intent.action === "destination" ? intent.destination : offering ? shortcuts.get(context) : undefined
      const projects = await getView({ action: "projects" })
      if (!live() || projects?.kind !== "projects") return
      shortcuts.prune(projects.projects.map(project => project.id))
      if (!destination) return finish(projects)
      if (!projects.projects.some(project => project.id === destination.projectId)) {
        return finish(projects, { notice: missingDestination })
      }

      const freshSelection = async () => {
        const view = await getView({ action: "projects" })
        if (view?.kind !== "projects" || !live()) return
        shortcuts.prune(view.projects.map(project => project.id))
        finish(view, { notice: missingDestination })
      }
      const project = await getView({ action: "project", id: destination.projectId })
      if (!live() || project?.kind !== "project") return
      if (project.project.id !== destination.projectId || project.mergedFrom) {
        shortcuts.invalidateProject(destination.projectId)
        return await freshSelection()
      }
      let mission: MissionView | undefined
      if (destination.missionId) {
        if (project.missions.some(row => row.id === destination.missionId && row.project_id === destination.projectId)) {
          const detail = await getView({ action: "mission", id: destination.missionId })
          if (!live() || detail?.kind !== "mission") return
          if (detail.mission.project_id === destination.projectId) mission = detail
        }
        if (!mission) {
          shortcuts.invalidateMission(destination)
          return await freshSelection()
        }
      }
      const selection = { destination, project: project.project, mission: mission?.mission }
      const mode = intent.action === "destination" ? intent.mode : undefined
      if (mode === "save" || mode === "open") {
        if (!await verifyWorkspace(context) || !live()) return
        if (mode === "open" && !sameDestination(shortcuts.get(context), destination)) return finish(projects)
        if (mode === "save") shortcuts.remember(context, destination)
      }
      finish(offering ? projects : mission ?? project, {
        selection, offer: offering, confirming: mode === "review",
        notice: mode === "save" ? (mission ? "Workspace mission saved for this session." : "Project suggestion saved for this session.") : undefined,
      })
    } catch {
      approval.invalidate(current)
      if (sameSession()) clear(accessDenied)
    } finally {
      current.reading = undefined
      done()
      if (sameSession()) {
        inFlight.current = false
        setBusy(false)
      }
    }
  }, [approval, serverId, scope, request, clear, navigationVersion, paseo, dropWorkspace])

  useEffect(() => {
    active.current = {}
    let mounted = true
    function stop() {
      mounted = false
      active.current = null
      const current = session.current
      if (current?.source) {
        approval.park(serverId, scope, current)
        session.current = null
        inFlight.current = false
      } else close()
    }
    const remove = approval.onClose(stop)

    // Wait until mount effects settle before consuming the one-use handoff.
    void Promise.resolve().then(async () => {
      if (!mounted) return
      const resumed = approval.resume(serverId, scope)
      if (resumed) {
        session.current = resumed
        setResult({ state: "opening" })
        inFlight.current = true
        setBusy(true)
        // Let any signed request from the previous screen settle before advancing its counter.
        await resumed.reading
        if (!mounted || session.current !== resumed) return
        if (!resumed.source) return clear(accessDenied)
        inFlight.current = false
        setBusy(false)
        return
      }
      const saved = approval.take(serverId, scope)
      if (!saved) return
      const { session: id, expiresAt } = saved.first
      const current: DashboardSession = { viewer: saved.viewer, id, seq: 1, expiresAt, hostDevice: true }
      const live = () => mounted && session.current === current
      session.current = current
      inFlight.current = true
      setBusy(true)
      setResult({ state: "opening", expiresAt })
      try {
        const selected = await read({ scopeOnly: true })
        if (selected.mode !== "connected" || selected.scope !== scope) throw Error("Journal changed")
        const view = await firstProjects(saved, first, live)
        if (!live()) return
        current.source = view.source
        current.expiresAt = undefined
        if (!approval.activate(serverId, scope, current)) return clear()
        inFlight.current = false
        setBusy(false)
        setResult({ state: "ready", view, presentation: { entry: latest.current.entry } })
      } catch {
        if (live()) clear("Could not verify first access. Authorize this dashboard separately. " + hostWarning)
      }
    })
    return () => { remove(); stop() }
    // RPC callbacks can change on rerender. Only a different host or scope ends this mount.
  }, [approval, serverId, scope])

  const expiresAt = "expiresAt" in result ? result.expiresAt : undefined
  useEffect(() => {
    if (expiresAt === undefined) return
    const current = session.current
    return approval.schedule(() => {
      if (session.current === current && current?.expiresAt === expiresAt) clear(expired)
    }, expiresAt - Date.now())
  }, [approval, expiresAt, clear])

  useEffect(() => {
    if (busy || result.state !== "pairing") return
    return approval.schedule(() => { void submit({ action: "claim" }) }, 2000)
  }, [approval, busy, result, submit])

  const presented = result.state === "ready" && session.current?.source && result.presentation?.entry === entry &&
    result.presentation.workspace === workspace && (!workspace || !discarded.current.has(workspace)) ? result.presentation : undefined
  const view = presented && result.state === "ready" ? result.view : undefined
  useEffect(() => {
    if (!busy && !view && session.current?.source) {
      void submit(workspace ? { action: "workspace", offer: true } : { action: "projects" }, { entry, workspace })
    }
  }, [entry, workspace, view, busy, result.state, submit])

  const refresh = useCallback(() => {
    if (!view || !presented) return
    if (presented.offer) void submit({ action: "workspace", offer: true }, presented)
    else if (presented.selection) void submit({
      action: "destination", destination: presented.selection.destination, mode: presented.confirming ? "review" : "select",
    }, presented)
    else void submit(currentTarget(view), presented)
  }, [view, presented, submit])
  useEffect(() => {
    if (view && !busy) return approval.schedule(refresh, 15000)
  }, [approval, view, busy, refresh])

  function updatePresentation(next: Presentation) {
    setResult(previous => previous.presentation === presented ? { ...previous, presentation: next } : previous)
  }
  const shortcuts = session.current?.shortcuts
  const suggestion = workspace && shortcuts?.suggestion(workspace)
  const pair = workspace && shortcuts?.get(workspace)
  const selected = presented?.selection?.destination
  const replacing = !!(selected && (selected.missionId ? pair?.missionId && !sameDestination(pair, selected)
    : suggestion && suggestion !== selected.projectId))
  const workspaceContext = workspaceEntry === "locked" ? rerunWorkspaceCommand :
    workspace && shortcuts && approval.marker(serverId) === workspace.marker ? <>
      <WorkspaceContext key={entry.lookup} request={workspace} hostLabel={host.label} styles={styles}
        show={!!view} discard={dropWorkspace} />
      {presented && <ShortcutControls presentation={presented} styles={styles} busy={busy}
        suggestion={!!suggestion} pair={!!pair?.missionId} replacing={replacing}
        submit={intent => { void submit(intent, presented) }}
        forget={kind => {
          if (inFlight.current || latest.current.entry !== entry || latest.current.workspace !== workspace || discarded.current.has(workspace) ||
            entry.version !== navigationVersion() || approval.marker(serverId) !== workspace.marker) return
          shortcuts.forget(workspace, kind)
          if (presented.offer && !!presented.selection?.mission === (kind === "mission")) {
            updatePresentation({ entry, workspace })
          } else updatePresentation({ ...presented, notice: undefined })
        }}
        cancel={() => updatePresentation({ ...presented, confirming: false })} />}
    </> : failedEntry === entry && view?.kind === "projects" ? (
      <Text accessibilityRole="alert" style={styles.warning}>
        Paseo could not verify this workspace. Run Open Matron for this workspace again to retry.
      </Text>
    ) : undefined
  return <NativeDashboard theme={theme} layout={layout} scope={scope}
    result={result.state === "ready" && !view ? { state: "opening" } : result}
    refreshing={busy} journalSwitch={journalSwitch} workspaceContext={workspaceContext}
    hideProjects={presented?.offer} refresh={refresh}
    controls={{
      authorize: () => { void authorize() },
      signedIn: !!session.current?.source,
      hostDevice: session.current?.hostDevice,
      logout: () => clear(session.current?.hostDevice ? "Signed out. " + hostWarning :
        "Signed out. Revoke any unused dashboard device in Matron."),
      navigate: (target, projectId) => {
        if (!presented) return
        if (workspace && target.action === "project") {
          void submit({ action: "destination", mode: "select", destination: { projectId: target.id } }, presented)
        } else if (workspace && target.action === "mission" && projectId) {
          void submit({ action: "destination", mode: "select", destination: { projectId, missionId: target.id } }, presented)
        } else void submit(target, presented)
      },
    }} />
}

export function NativeDashboard({ theme, layout, scope, result, refresh, refreshing, controls, journalSwitch, workspaceContext, hideProjects }: Pick<PluginScreenProps, "theme" | "layout"> & {
  scope: string, result: NativeState, refresh: () => void, refreshing: boolean, controls?: NativeControls, journalSwitch?: ReactNode,
  workspaceContext?: ReactNode, hideProjects?: boolean,
}) {
  const styles = useStyles(theme, layout.compact)
  const data = "view" in result && result.view.scope === scope ? result.view : null
  const projects = data?.kind === "projects" ? data.projects : data?.kind === "project" ? [data.project] : []
  const missions = data?.kind === "mission" ? [data.mission] : data?.kind === "project" ? data.missions : []
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View style={styles.toolbar}>
        <View style={styles.heading}>
          <Text accessibilityRole="header" style={styles.title}>Matron Journal</Text>
          {data && <Text style={styles.description}>
            {data.source.account} · {data.source.endpoint} · Last refresh {formatTime(data.refreshedAt)}
          </Text>}
        </View>
        <View style={styles.filters}>
          {(data || !controls) && <Pressable accessibilityRole="button" disabled={refreshing} onPress={refresh} style={styles.button}>
            <Text style={styles.copy}>{refreshing ? "Refreshing…" : "Refresh"}</Text>
          </Pressable>}
          {controls?.signedIn && controls.logout && <Pressable accessibilityRole="button" onPress={controls.logout} style={styles.button}>
            <Text style={styles.copy}>Sign out</Text>
          </Pressable>}
        </View>
      </View>
      {journalSwitch}
      {typeof workspaceContext === "string" ? <Text style={styles.description}>{workspaceContext}</Text> : workspaceContext}
      {result.state === "pairing" && <View style={styles.statusBox}>
        <Text style={styles.sectionTitle}>Approve in Matron</Text>
        <Text selectable style={styles.projectTitle}>{result.code}</Text>
        <Text style={styles.description}>
          On the native Matron device holding the approval key for the connected account, open Add Agent.
          Enter only the code shown here. Paseo checks automatically.
        </Text>
        <Text style={styles.description}>
          Approval creates a Matron agent device with write access. The dashboard reads only. Revoke the device in Matron when you are done.
        </Text>
        {result.pending && <Text accessibilityRole="alert" style={styles.copy}>Waiting for approval in Matron.</Text>}
        <View style={styles.filters}>
          <Pressable accessibilityRole="button" onPress={controls?.logout} style={styles.button}>
            <Text style={styles.copy}>Cancel</Text>
          </Pressable>
        </View>
      </View>}
      {result.state === "opening" && <Text style={styles.description}>Verifying access to projects…</Text>}
      {!data && result.state !== "pairing" && result.state !== "opening" && <View accessibilityRole="alert" style={styles.statusBox}>
        <Text style={styles.sectionTitle}>{result.state === "denied" && controls ? "Dashboard locked" : "Journal unavailable"}</Text>
        <Text style={styles.description}>{"message" in result && result.message ? result.message : controls
          ? "Authorize this dashboard in Matron to read Journal records."
          : "Reconnect and refresh to check access."}</Text>
        {result.state === "denied" && controls?.authorize &&
          <Pressable accessibilityRole="button" disabled={refreshing} onPress={controls.authorize} style={styles.button}>
            <Text style={styles.copy}>{refreshing ? "Please wait…" : "Authorize with Matron"}</Text>
          </Pressable>}
      </View>}
      {data && <>
        {controls && <Text style={styles.description}>
          Matron device #{data.source.deviceId}. {controls.hostDevice ? hostWarning : "Revoke this dashboard device in Matron when finished."}
        </Text>}
        {data.kind !== "projects" && controls?.navigate &&
          <Pressable accessibilityRole="button" disabled={refreshing}
            onPress={() => controls.navigate?.(data.kind === "mission" && data.mission.project_id
              ? { action: "project", id: data.mission.project_id } : { action: "projects" })} style={styles.button}>
            <Text style={styles.copy}>{data.kind === "mission" && data.mission.project_id ? "Back to project" : "Back to projects"}</Text>
          </Pressable>}
        {result.state === "stale" && <Text accessibilityRole="alert" style={styles.warning}>Offline · Showing stale data</Text>}
        <Text style={styles.description}>Use these record numbers in native Matron. Answer questions there, then refresh.</Text>
        {data.kind === "projects" && !projects.length && <Text style={styles.copy}>No visible projects.</Text>}
        {data.kind === "project" && data.mergedFrom &&
          <Text style={styles.copy}>Project #{data.mergedFrom.num} merged into #{data.project.num}.</Text>}
        {!hideProjects && projects.map(p => <View key={p.id} style={styles.statusBox}>
          <Text style={data.kind === "projects" && controls?.navigate ? styles.link : styles.projectTitle}
            accessibilityRole={data.kind === "projects" && controls?.navigate ? "link" : undefined}
            onPress={data.kind === "projects" && !refreshing && controls?.navigate
              ? () => controls.navigate?.({ action: "project", id: p.id }) : undefined}>Project #{p.num} · {p.title}</Text>
          <Text style={styles.copy}>{p.state} · {p.status ?? "Status unavailable"}</Text>
        </View>)}
        {data.kind !== "projects" && <View style={styles.columns}>
          <View style={styles.column}>
            <Text style={styles.sectionTitle}>Missions</Text>
            {!missions.length && <Text style={styles.description}>No visible missions.</Text>}
            {missions.map(m => <View key={m.id} style={styles.card}>
              <Text style={data.kind === "project" && controls?.navigate ? styles.link : styles.cardTitle}
                accessibilityRole={data.kind === "project" && controls?.navigate ? "link" : undefined}
                onPress={data.kind === "project" && !refreshing && controls?.navigate
                  ? () => controls.navigate?.({ action: "mission", id: m.id }, data.project.id) : undefined}>#{m.num} · {m.title}</Text>
              <Text style={styles.copy}>{m.state} · {m.status ?? "Status unavailable"}</Text>
            </View>)}
            {data.kind === "mission" && <Group styles={styles} label="Linked conversations">
              {!data.conversations?.length && <Text style={styles.description}>{data.conversations ? "None" : "Unavailable"}</Text>}
              {data.conversations?.map(c => <Text key={c.id} style={styles.copy}>{c.title ?? c.id}</Text>)}
            </Group>}
          </View>
          <View style={styles.column}>
            <Group styles={styles} label="Questions waiting for you">
              {!data.questions?.length && <Text style={styles.description}>{data.questions ? "No pending questions." : "Unavailable"}</Text>}
              {data.questions?.map(q => <Text key={q.id} style={styles.copy}>#{q.num} · {q.title}</Text>)}
            </Group>
            <Group styles={styles} label={data.kind === "project" ? "Recent milestones" : "Milestones"}>
              {!data.milestones?.length && <Text style={styles.description}>{data.milestones ? "None" : "Unavailable"}</Text>}
              {data.milestones?.map(m => <Text key={m.id} style={styles.copy}>#{m.num} · {m.title}</Text>)}
            </Group>
          </View>
        </View>}
      </>}
    </ScrollView>
  )
}

export function DashboardScreen({ host, layout, navigation, theme, params, approval, workspaceNavigation }: PluginScreenProps & {
  approval: Approval, workspaceNavigation: WorkspaceNavigation,
}) {
  const styles = useStyles(theme, layout.compact)
  const [filter, setFilter] = useState<Filter>("all")
  const readDashboard = useRpc(dashboardRpc)
  const { selection, offline: unavailable, status: hostStatus } = useSelection(host.id, approval)
  const { lookup } = params
  const version = useSyncExternalStore(workspaceNavigation.subscribe, workspaceNavigation.version)
  const entry = useMemo(() => ({ lookup, version }), [lookup, version])
  const [delivery, setDelivery] = useState<{
    entry: DashboardEntry, serverId: string, context: WorkspaceRequest | "locked",
  }>()
  const discardWorkspace = useCallback((request?: WorkspaceRequest) => {
    setDelivery(current => current?.context !== "locked" && (!request || current?.context === request) ? undefined : current)
  }, [])
  useEffect(() => {
    let active = true
    // A version change hides the old entry before Paseo delivers the next params.
    // Consume only once those params arrive, after the mount effects settle.
    void Promise.resolve().then(() => {
      if (!active || entry.version !== workspaceNavigation.version()) return
      const context = workspaceNavigation.consume(lookup, host.id)
      setDelivery(context ? { entry, serverId: host.id, context } : undefined)
    })
    return () => { active = false }
  }, [workspaceNavigation, host.id, lookup])
  useEffect(() => {
    if (delivery && (delivery.entry !== entry || delivery.serverId !== host.id ||
      selection.data?.mode === "standalone" || unavailable || selection.isError ||
      (delivery.context !== "locked" && approval.marker(host.id) !== delivery.context.marker))) {
      setDelivery(undefined)
    }
  }, [approval, delivery, entry, host.id, selection.data?.mode, selection.data?.scope, unavailable, selection.isError])
  const workspaceEntry = delivery?.entry === entry && delivery.serverId === host.id ? delivery.context : undefined
  const policy = {
    enabled: !unavailable, networkMode: "always", retry: false, gcTime: 0,
    refetchInterval: 15000, refetchOnWindowFocus: "always", refetchOnReconnect: "always",
  } as const
  const scope = selection.data?.scope
  const query = useQuery({
    ...policy,
    queryKey: ["journal-dashboard", host.id, scope],
    queryFn: () => readDashboard({ scope }),
    enabled: !unavailable && selection.data?.mode === "standalone",
  })
  const journalSwitch = !unavailable && !selection.isError && selection.data && <JournalSwitch
    key={host.id + "/" + selection.data.scope} host={host} theme={theme}
    mode={selection.data.mode} scope={selection.data.scope} approval={approval} />
  const connected = selection.data?.mode === "connected" ? selection.data : undefined
  if (connected && hostStatus === "online" && !selection.isError) {
    return <ConnectedDashboard key={host.id + "/" + connected.scope} theme={theme} layout={layout} scope={connected.scope}
      host={host} approval={approval} journalSwitch={journalSwitch} entry={entry} workspaceEntry={workspaceEntry}
      navigationVersion={workspaceNavigation.version} discardWorkspace={discardWorkspace} />
  }
  if (connected || query.data?.mode === "connected" || selection.isError) {
    return <NativeDashboard theme={theme} layout={layout} scope={scope ?? ""}
      result={{ state: "unavailable" }}
      refresh={() => { void selection.refetch() }} refreshing={selection.isFetching || unavailable} />
  }

  const stale = unavailable || query.isError
  const snapshot = query.data && "projects" in query.data && query.data.scope === scope ? query.data : undefined
  const projects = snapshot?.projects ?? []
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
        <View style={styles.heading}>
          <Text accessibilityRole="header" style={styles.title}>Project dashboard</Text>
          <Text style={styles.description}>
            {host.label} · Local SQLite · {query.dataUpdatedAt ? "Last refresh " + formatTime(query.dataUpdatedAt) : "No refresh yet"}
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

      {journalSwitch}
      {stale && (
        <View style={[styles.statusBox, styles.warningBox]} accessibilityRole="alert">
          <Text style={[styles.sectionTitle, styles.warning]}>
            {snapshot ? "Showing stale Journal data" : "Journal unavailable"}
          </Text>
          <Text style={styles.description}>
            {unavailable ? "Reconnect to the selected host to refresh." : "Journal data could not be refreshed. Try again."}
          </Text>
        </View>
      )}

      {snapshot ? (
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

      {snapshot && visible.length === 0 && (
        <View style={styles.statusBox}>
          <Text style={styles.copy}>{projects.length ? "No missions match this view." : "No projects recorded yet."}</Text>
        </View>
      )}
      {visible.length > 0 && (
        <View style={styles.statusBox}>
          <Text style={styles.sectionTitle}>Operator actions</Text>
          <Text style={styles.description}>
            Run the Matron operator CLI (server/operator.ts) on the selected daemon host. Review the current mission before
            recording a decision or starting a worker. Use recheck to refresh a pull request.
          </Text>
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
