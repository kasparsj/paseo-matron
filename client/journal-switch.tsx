import { openExternalUrl, type PluginSurfaceProps, useHosts, useRpc } from "@getpaseo/plugin/client"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native"
import { dashboardRpc } from "../shared/dashboard.ts"
import { setupRpc, switchRpc, type SwitchReply, type SwitchRequest } from "../shared/switch.ts"
import type { Approval, Setup } from "./approval.ts"
import { createViewer } from "./proof.ts"

type Mode = "standalone" | "connected"
type Step = Extract<SwitchReply, { state: "pairing" | "review" | "local" }>

const cleanup = " Revoke any unused agent in Matron. Revoking the active host device blocks everyone."
const operatorGuide = "https://github.com/Matronhq/matron-journal/blob/e407d2d0f0d8b77823520d0ef4d4fa6c7e6200e3/README.md"

export function useSelection(serverId: string, approval: Approval) {
  const read = useRpc(dashboardRpc)
  const client = useQueryClient()
  const status = useHosts().find(candidate => candidate.serverId === serverId)?.status
  const offline = status !== "online"
  const selection = useQuery({
    queryKey: offline ? ["journal-scope", serverId, "offline"] : ["journal-scope", serverId],
    queryFn: async () => {
      await approval.waitForCommit()
      const { mode, scope } = await read({ scopeOnly: true })
      return { mode, scope }
    },
    enabled: !offline, networkMode: "always", retry: false, gcTime: 0,
    placeholderData: (previous, query) => query?.queryKey[1] === serverId ? previous : undefined,
    refetchInterval: 15000, refetchOnWindowFocus: "always", refetchOnReconnect: "always",
  })
  useEffect(() => {
    // Reconnect must read the selection again before mounting the switch.
    if (offline) client.removeQueries({ queryKey: ["journal-scope", serverId], exact: true })
  }, [client, offline, serverId])
  const { mode, scope } = selection.data ?? {}
  const unavailable = offline || selection.isPlaceholderData
  useEffect(() => {
    if (unavailable || selection.isError || mode) {
      approval.observe(serverId, !unavailable && !selection.isError && mode === "connected" ? scope : undefined)
    }
  }, [approval, serverId, unavailable, selection.isError, mode, scope])
  return { selection, offline: unavailable, status: selection.isPlaceholderData && !offline ? "connecting" as const : status }
}

export function JournalSwitch({ host, theme, mode, scope, approval, openDashboard }: Pick<PluginSurfaceProps, "host" | "theme"> & {
  mode: Mode
  scope: string
  approval: Approval
  openDashboard?: () => void
}) {
  const request = useRpc(switchRpc)
  const signed = useRpc(setupRpc)
  const client = useQueryClient()
  const [entry, setEntry] = useState<"guidance" | "connect">()
  const [endpoint, setEndpoint] = useState("")
  const [account, setAccount] = useState("")
  const [step, setStep] = useState<Step>()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState("")
  const [hostOnly, setHostOnly] = useState(!globalThis.crypto?.subtle || typeof TextEncoder === "undefined")
  const setup = useRef<Setup | undefined>(undefined)
  const generation = useRef(0)
  const inFlight = useRef(false)
  const queryKey = ["journal-scope", host.id]
  const { colors } = theme
  const styles = StyleSheet.create({
    card: { backgroundColor: colors.surface1, borderRadius: 8, borderWidth: 1, borderColor: colors.border, padding: 14, gap: 8 },
    title: { color: colors.foreground, fontSize: 14, fontWeight: "600" },
    description: { color: colors.foregroundMuted, fontSize: 13 },
    text: { color: colors.foreground, fontSize: 14, flexShrink: 1 },
    code: { color: colors.foreground, fontSize: 20, fontWeight: "700" },
    input: { color: colors.foreground, backgroundColor: colors.surface0, borderColor: colors.border, borderWidth: 1, borderRadius: 6, minHeight: 40, paddingHorizontal: 10 },
    actions: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-start", gap: 8 },
    button: { minHeight: 40, justifyContent: "center", paddingHorizontal: 12, borderWidth: 1, borderRadius: 6, borderColor: colors.border, backgroundColor: colors.surface2 },
    disabled: { opacity: 0.6 },
  })

  useLayoutEffect(() => {
    function stop() {
      generation.current++
      setup.current?.cancel()
      setup.current = undefined
    }
    const remove = approval.onClose(stop)
    return () => { remove(); stop() }
  }, [approval])

  function reset(notice: string) {
    generation.current++
    setup.current?.cancel()
    setup.current = undefined
    inFlight.current = false
    setBusy(false)
    setStep(undefined)
    setEntry(undefined)
    setEndpoint("")
    setAccount("")
    setMessage(notice)
  }

  useEffect(() => {
    if (!step) return
    const generationAtStart = generation.current
    return approval.schedule(() => {
      if (generation.current !== generationAtStart) return
      reset("This request expired. Check the current Journal before trying again." + cleanup)
      void client.invalidateQueries({ queryKey, exact: true })
    }, step.expiresAt - Date.now())
  }, [approval, step])

  useEffect(() => {
    if (step?.state !== "pairing" || busy) return
    const attempt = generation.current
    return approval.schedule(() => {
      if (generation.current === attempt) continueSwitch("check")
    }, 2000)
  }, [approval, step, busy])

  async function submit(input: SwitchRequest) {
    // The cache can change before React unmounts the switch for the old scope.
    const selected = () => {
      const state = client.getQueryState<{ mode: Mode, scope: string }>(queryKey)
      return state?.status === "success" && state.data?.mode === mode && state.data.scope === scope
    }
    if (inFlight.current || !selected()) return
    const attempt = generation.current
    const current = () => generation.current === attempt
    inFlight.current = true
    setBusy(true)
    setMessage("")
    try {
      if (input.action === "pair" && !hostOnly) {
        let viewer
        try {
          viewer = await createViewer()
        } catch {
          if (current() && selected()) {
            setHostOnly(true)
            setMessage("Secure signing is unavailable. You can still connect the host separately.")
          }
          return
        }
        if (!current() || !selected()) return
        setup.current = approval.begin({
          serverId: host.id, localScope: scope, endpoint: input.endpoint, account: input.account,
        }, viewer, signed)
      }
      if (input.action === "confirm") void client.cancelQueries({ queryKey, exact: true })
      let reply: SwitchReply
      if (mode === "standalone" && !hostOnly) {
        if (!setup.current || input.action === "local" || input.action === "cancel") throw Error("Missing setup")
        reply = await setup.current.run(input.action)
      } else {
        reply = await request(input)
      }
      if (!current() || !selected()) {
        if (reply.state === "changed") void client.invalidateQueries({ queryKey, exact: true })
        return
      }
      if (reply.state === "pairing" || reply.state === "review" || reply.state === "local") {
        setStep(reply)
      } else if (reply.state === "pending") {
        setStep(previous => previous && { ...previous })
      } else if (reply.state === "changed") {
        const open = setup.current && openDashboard
        reset("")
        void client.cancelQueries({ queryKey, exact: true })
        client.setQueryData<{ mode: Mode, scope: string }>(queryKey, previous =>
          previous?.scope === scope ? { mode: reply.mode, scope: reply.scope } : previous)
        void client.invalidateQueries({ queryKey, exact: true })
        open?.()
      } else if (reply.state === "error") {
        reset(reply.message + (setup.current ? cleanup : ""))
        void client.invalidateQueries({ queryKey, exact: true })
      }
    } catch {
      if (current() && selected()) reset("Could not verify the switch. Check the Journal address and current selection." + cleanup)
      void client.invalidateQueries({ queryKey, exact: true })
    } finally {
      if (current()) {
        inFlight.current = false
        setBusy(false)
      }
    }
  }

  function button(label: string, press: () => void, disabled = false) {
    const unavailable = (busy && press !== cancel) || disabled
    return <Pressable accessibilityRole="button" disabled={unavailable}
      onPress={press} style={[styles.button, unavailable && styles.disabled]}>
      <Text style={styles.text}>{label}</Text>
    </Pressable>
  }

  function cancel() {
    if (step && !setup.current && step.expiresAt > Date.now()) {
      void request({ action: "cancel", scope, ticket: step.ticket }).catch(() => {})
    }
    reset(mode === "standalone" && (step || busy) ? "Setup canceled." + cleanup : "")
    if (busy) void client.invalidateQueries({ queryKey, exact: true })
  }

  function continueSwitch(action: "check" | "confirm") {
    if (!step || step.expiresAt <= Date.now()) return
    void submit({ action, scope, ticket: step.ticket })
  }

  return <View style={styles.card}>
    <Text style={styles.title}>Journal on {host.label}</Text>
    <Text style={styles.description}>{mode === "connected" ? "Remote Matron Journal" : "Local SQLite"}</Text>
    {mode === "standalone" && !step && <Text style={styles.description}>
      Switching changes the Journal for everyone on this Paseo host. Local records are preserved.
    </Text>}
    {!step && !entry && <View style={styles.actions}>
      {mode === "standalone" ? <>
        {button("Connect existing Journal", () => { setMessage(""); setEntry("connect") })}
        {button("Set up one Journal", () => { setMessage(""); setEntry("guidance") })}
      </> : button("Switch to local Journal", () => { void submit({ action: "local", scope }) })}
    </View>}
    {!step && entry === "guidance" && <>
      <Text style={styles.title}>Set up a shared Journal outside Paseo</Text>
      <Text style={styles.description}>
        Ask the service owner whether a Journal already exists. If it does, cancel and use Connect existing Journal.
        Confirm its owner, supported version, backup and intended account.
      </Text>
      <Text style={styles.description}>
        For a new Journal, choose one operator and one machine. Run it under a dedicated OS account with private
        persistent storage, supervised restart and a single writer. Keep its lifecycle independent of Paseo.
      </Text>
      <Text style={styles.description}>
        Keep the Journal port on loopback behind a trusted HTTPS proxy that supports WebSockets and replaces forwarded
        IP headers. Restrict access and verify the hostname, certificate and reachability from each host and native client.
      </Text>
      <Text style={styles.description}>
        Record the service owner and canonical HTTPS address. Arrange native account login, second factor, recovery codes
        and an approval key. Keep admin rights separate. Pin and record the builds in use. Before upgrading, verify pairing,
        identity, reads, revocation and events on an isolated copy.
      </Text>
      <Text style={styles.description}>
        Pause writes to take a consistent snapshot of the database, media and configuration. Store encrypted backups off
        the service host with restricted access. Protect the token encryption key separately and rehearse restore offline.
        Before switching to a restored instance, take the old instance out of service. Reconcile later writes, revocations,
        device registrations, pending sends and event positions before reopening access. For rollback, restore the matching
        prior version and data together. Never downgrade in place.
      </Text>
      <Text style={styles.description}>
        Once the operator has the HTTPS address, continue on a trusted private Paseo host where you have daemon management access.
        Check that both hosts use the same origin and account ID, with a different agent device on each host.
      </Text>
      <View style={styles.actions}>
        {button("Open upstream Journal instructions", () => {
          const attempt = generation.current
          void openExternalUrl(operatorGuide).catch(() => {
            if (generation.current === attempt) setMessage("Could not open the upstream Journal instructions.")
          })
        })}
        {button("I confirmed there is no existing Journal", () => {
          generation.current++
          setMessage("")
          setEntry("connect")
        })}
        {button("Cancel", cancel)}
      </View>
    </>}
    {!step && entry === "connect" && <>
      <Text style={styles.description}>Enter the HTTPS address of your Matron Journal and your Matron account name.</Text>
      {hostOnly && <Text style={styles.description}>
        This client cannot sign dashboard requests. You can connect the host, but remote records will stay locked here.
      </Text>}
      <TextInput accessibilityLabel="Journal URL" autoCapitalize="none" autoCorrect={false} keyboardType="url"
        placeholder="https://journal.example.com" placeholderTextColor={colors.foregroundMuted}
        value={endpoint} maxLength={2048} editable={!busy} onChangeText={setEndpoint} style={styles.input} />
      <TextInput accessibilityLabel="Matron account name" autoCapitalize="none" autoCorrect={false}
        placeholder="Matron account name" placeholderTextColor={colors.foregroundMuted}
        value={account} maxLength={256} editable={!busy} onChangeText={setAccount} style={styles.input} />
      <View style={styles.actions}>
        {button("Get host pairing code", () => {
          void submit({ action: "pair", scope, endpoint: endpoint.trim().replace(/\/$/, ""), account: account.trim() })
        }, !endpoint.trim() || !account.trim())}
        {button("Cancel", cancel)}
      </View>
    </>}
    {step?.state === "pairing" && <>
      <Text style={styles.title}>Approve this host in Matron</Text>
      <Text style={styles.code} selectable>{step.code}</Text>
      <Text style={styles.description}>
        On the native Matron device holding the approval key for {account.trim()}, open Add Agent.
        Enter only the code shown here and give the agent a recognizable name.
      </Text>
      <Text style={styles.description}>
        Approval creates an agent with write access. This dashboard only reads records.
        Confirming here changes the Journal for everyone on this Paseo host.
      </Text>
      <Text style={styles.description} accessibilityLiveRegion="polite">
        Checking automatically until {new Date(step.expiresAt).toLocaleTimeString()}.
      </Text>
      <View style={styles.actions}>
        {button("Cancel", cancel)}
      </View>
    </>}
    {step?.state === "review" && <>
      <Text style={styles.title}>Confirm remote Journal</Text>
      <Text style={styles.text}>{step.source.endpoint}</Text>
      <Text style={styles.text}>{step.source.account} · Account #{step.source.accountId} · Device #{step.source.deviceId}</Text>
      <Text style={styles.description}>
        Verify the account and device in Matron. Switching applies to everyone using this Paseo host.
        Local records are preserved. Revoking this device in Matron blocks access for the entire host.
      </Text>
      <Text style={styles.description}>
        {hostOnly ? "Each dashboard needs separate approval." :
          "Access stays in memory while this client is loaded. Sign out on shared devices. Other clients need separate approval."}
      </Text>
      <View style={styles.actions}>
        {button("Use remote Journal", () => continueSwitch("confirm"))}
        {button("Cancel", cancel)}
      </View>
    </>}
    {step?.state === "local" && <>
      <Text style={styles.title}>Confirm local Journal</Text>
      <Text style={styles.description}>
        Everyone using this Paseo host will return to its saved local records. The remote connection will be forgotten.
        Revoke the host’s old device and any dashboard devices in Matron.
      </Text>
      <View style={styles.actions}>
        {button("Use local Journal", () => continueSwitch("confirm"))}
        {button("Cancel", cancel)}
      </View>
    </>}
    {busy && step?.state !== "pairing" && <Text style={styles.description} accessibilityLiveRegion="polite">Working…</Text>}
    {message && <Text style={styles.text} accessibilityRole="alert">{message}</Text>}
  </View>
}

export function JournalSettings({ host, theme, approval, openDashboard }: PluginSurfaceProps & {
  approval: Approval, openDashboard: () => void,
}) {
  const { offline, selection } = useSelection(host.id, approval)
  if (!offline && !selection.isError && selection.data) {
    const { mode, scope } = selection.data
    return <JournalSwitch key={host.id + "/" + scope} host={host} theme={theme} mode={mode} scope={scope}
      approval={approval} openDashboard={openDashboard} />
  }
  return <Text style={{ color: theme.colors.foregroundMuted }}>
    {offline ? "Reconnect to this Paseo host to change its Journal." :
      selection.isError ? "The host’s Journal settings are unavailable." : "Loading Journal settings…"}
  </Text>
}
