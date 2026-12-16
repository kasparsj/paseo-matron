import { type PluginSurfaceProps, useHosts, useRpc } from "@getpaseo/plugin/client"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useEffect, useRef, useState } from "react"
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native"
import { dashboardRpc } from "../shared/dashboard.ts"
import { switchRpc, type SwitchReply, type SwitchRequest } from "../shared/switch.ts"

type Mode = "standalone" | "connected"
type Step = Extract<SwitchReply, { state: "pairing" | "review" | "local" }>

export function JournalSwitch({ host, theme, mode, scope }: Pick<PluginSurfaceProps, "host" | "theme"> & {
  mode: Mode
  scope: string
}) {
  const request = useRpc(switchRpc)
  const client = useQueryClient()
  const [form, setForm] = useState(false)
  const [endpoint, setEndpoint] = useState("")
  const [account, setAccount] = useState("")
  const [step, setStep] = useState<Step>()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState("")
  const mounted = useRef(false)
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

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  useEffect(() => {
    if (!step) return
    const timer = setTimeout(() => {
      setStep(undefined)
      setMessage("This request expired. Start again. Check for any leftover device in Matron.")
    }, Math.max(0, step.expiresAt - Date.now()))
    return () => clearTimeout(timer)
  }, [step])

  async function submit(input: SwitchRequest) {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setMessage("")
    try {
      const reply = await request(input)
      if (reply.state === "changed") {
        await client.cancelQueries({ queryKey, exact: true })
        const next = { mode: reply.mode, scope: reply.scope }
        client.setQueryData<typeof next & { state?: "denied" }>(queryKey, current =>
          current?.scope !== input.scope ? current : reply.mode === "connected" ? { ...next, state: "denied" } : next)
        await client.invalidateQueries({ queryKey, exact: true })
      }
      if (!mounted.current) return
      if (reply.state === "pairing" || reply.state === "review" || reply.state === "local") {
        setStep(reply)
      } else if (reply.state === "pending") {
        setMessage("Still waiting for your approval in Matron.")
      } else {
        setStep(undefined)
        if (reply.state === "error") setMessage(reply.message)
        if (reply.state === "changed" || input.action === "cancel") setForm(false)
        if (input.action === "cancel" && step?.state === "review" && reply.state !== "error") {
          setMessage("Switch canceled. Revoke the newly paired host device in Matron.")
        }
      }
    } catch {
      if (!mounted.current) return
      setStep(undefined)
      setMessage("Could not verify the switch. Check the current Journal before trying again.")
      void client.invalidateQueries({ queryKey, exact: true })
    } finally {
      inFlight.current = false
      if (mounted.current) setBusy(false)
    }
  }

  function button(label: string, press: () => void, disabled = false) {
    const unavailable = busy || disabled
    return <Pressable accessibilityRole="button" disabled={unavailable}
      onPress={press} style={[styles.button, unavailable && styles.disabled]}>
      <Text style={styles.text}>{label}</Text>
    </Pressable>
  }

  function continueSwitch(action: "check" | "confirm" | "cancel") {
    if (!step || step.expiresAt <= Date.now()) return
    void submit({ action, scope, ticket: step.ticket })
  }

  return <View style={styles.card}>
    <Text style={styles.title}>Journal on {host.label}</Text>
    <Text style={styles.description}>{mode === "connected" ? "Remote Matron Journal" : "Local SQLite"}</Text>
    {!step && !form && <View style={styles.actions}>
      {mode === "standalone"
        ? button("Connect remote Journal", () => { setMessage(""); setForm(true) })
        : button("Switch to local Journal", () => { void submit({ action: "local", scope }) })}
    </View>}
    {!step && form && <>
      <Text style={styles.description}>Enter the HTTPS address of your Matron Journal and your Matron account name.</Text>
      <TextInput accessibilityLabel="Journal URL" autoCapitalize="none" autoCorrect={false} keyboardType="url"
        placeholder="https://journal.example.com" placeholderTextColor={colors.foregroundMuted}
        value={endpoint} maxLength={2048} editable={!busy} onChangeText={setEndpoint} style={styles.input} />
      <TextInput accessibilityLabel="Matron account name" autoCapitalize="none" autoCorrect={false}
        placeholder="Matron account name" placeholderTextColor={colors.foregroundMuted}
        value={account} maxLength={256} editable={!busy} onChangeText={setAccount} style={styles.input} />
      <View style={styles.actions}>
        {button("Get host pairing code", () => { void submit({ action: "pair", scope, endpoint: endpoint.trim(), account: account.trim() }) }, !endpoint.trim() || !account.trim())}
        {button("Cancel", () => { setMessage(""); setForm(false) })}
      </View>
    </>}
    {step?.state === "pairing" && <>
      <Text style={styles.title}>Approve this host in Matron</Text>
      <Text style={styles.code} selectable>{step.code}</Text>
      <Text style={styles.description}>
        Use your intended Matron account. Give the new agent device a recognizable name so you can revoke it later.
        The device has write permission in Matron. This plugin uses it to read Journal records.
      </Text>
      <View style={styles.actions}>
        {button("Check host approval", () => continueSwitch("check"))}
        {button("Cancel", () => continueSwitch("cancel"))}
      </View>
    </>}
    {step?.state === "review" && <>
      <Text style={styles.title}>Confirm remote Journal</Text>
      <Text style={styles.text}>{step.source.endpoint}</Text>
      <Text style={styles.text}>{step.source.account} · Account #{step.source.accountId} · Device #{step.source.deviceId}</Text>
      <Text style={styles.description}>
        Verify the account and device in Matron. Switching applies to everyone using this Paseo host.
        Local records are preserved. Dashboard viewers will approve access separately.
      </Text>
      <View style={styles.actions}>
        {button("Use remote Journal", () => continueSwitch("confirm"))}
        {button("Cancel", () => continueSwitch("cancel"))}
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
        {button("Cancel", () => continueSwitch("cancel"))}
      </View>
    </>}
    {busy && <Text style={styles.description} accessibilityLiveRegion="polite">Working…</Text>}
    {message && <Text style={styles.text} accessibilityRole="alert">{message}</Text>}
  </View>
}

export function JournalSettings({ host, theme }: PluginSurfaceProps) {
  const read = useRpc(dashboardRpc)
  const status = useHosts().find(candidate => candidate.serverId === host.id)?.status
  const offline = status !== undefined && status !== "online"
  const selection = useQuery({
    queryKey: ["journal-scope", host.id],
    queryFn: () => read({ scopeOnly: true }),
    enabled: !offline, networkMode: "always", retry: false, gcTime: 0,
    refetchInterval: 15000, refetchOnWindowFocus: "always", refetchOnReconnect: "always",
  })
  if (!offline && !selection.isError && selection.data) {
    const { mode, scope } = selection.data
    return <JournalSwitch key={host.id + "/" + scope} host={host} theme={theme} mode={mode} scope={scope} />
  }
  return <Text style={{ color: theme.colors.foregroundMuted }}>
    {offline ? "Reconnect to this Paseo host to change its Journal." :
      selection.isError ? "The host’s Journal settings are unavailable." : "Loading Journal settings…"}
  </Text>
}
