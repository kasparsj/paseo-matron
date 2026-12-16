# Phase 5 operator-only implementation

This report describes the operator-only baseline at `2575a2f`. See [Phase 5.1](phase-5.1-viewer.md) for the later dashboard authorization flow and updated installed test.

**Operator reads passed. The connected dashboard remains blocked.** On Paseo 0.19.2, two different clients of one test daemon received the same denial. Neither could read the paired account. A private operator terminal could read the same two missions before and after the native fixture answered a question. No tracker update or worker start came from Paseo.

Tested on Ubuntu with Node 22.22.0, Paseo 0.19.2 and changes on top of `6da7616024b1e8e8cb4974b3a8eac0851f5f491c`. Public Journal was a clean temporary checkout of [MatronHQ/matron-journal e407d2d](https://github.com/MatronHQ/matron-journal/tree/e407d2d0f0d8b77823520d0ef4d4fa6c7e6200e3) with existing dependencies. Test accounts, approvals and terminal input were scripted. See [operator commands](../README.md#read-a-disposable-matron-journal), [independent verification](phase-5-verification.md) and [agreed workflow](phase-5-workflow.md).

## Access boundary

- **Viewer.** The [Paseo handler contract](https://paseo.sh/docs/plugins/reference.md) and installed SDK expose a daemon API. A separate disposable server plugin returned the property names of its RPC context for two distinct SDK client IDs. Both returned only `paseo`. Both clients used the fixture daemon's local credential. Neither proved a human identity or Matron account. The installed Matron handler has no remote tracker route. A host, scope, supplied account or open agent gives no entitlement.
- **Operator.** Use a trusted terminal and a private daemon home. The CLI accepts only a canonical HTTPS origin or the explicit IPv4 loopback fixture. Redirects fail. Approval happens in Matron. The one-time claim supplies the dedicated agent token and device ID together. The operator checks that ID against the native device and confirms the exact origin and account returned by `GET /me`. That route returns account identity only. It cannot independently attest to a device. The client checks the account name and ID again before and after each tracker read.
- **Credential.** The agent token has write authority upstream. The reader sends POST only to `/pair/start` and `/pair/claim` during enrollment. Afterward it uses GET for `/me`, `/projects`, `/projects/:id` and `/missions/:id`. No client credentials, tokens, approval codes or tracker payloads belong in logs. The home stores the selected backend in `paseo-matron/backend/current.json` with mode 0600 under private directories. A digest detects accidental substitutions. Anyone controlling that OS account can bypass these checks. A canceled claim or wrong account can leave an issued device. Revoke it in Matron.
- **Data.** The [native schema](../shared/native.ts) keeps owned IDs, numbers, titles, state, status, pending questions, milestones and visible conversation references. Project milestones are the native recent subset. Unavailable collections are null. Unknown extensions give no rights. Native record numbers guide navigation because no app link was verified. Questions and milestones must belong to a visible mission in the requested view. The dashboard RPC cannot encode connected records.

## Switching and recovery

Missing configuration selects local SQLite. An invalid selection or missing file inside an existing backend directory fails closed. Enrollment checks active attempts again under the same SQLite write lock used by local operations. An open reservation, uncertain send or unreported worker blocks selection. A switch changes the random scope. Each grant digest includes that scope, so a saved grant cannot work after a switch, even when the operator returns to SQLite. The next grant removes expired rows. The credential stays out of that scope. Old handles check their original scope inside each transaction, including late PR and worker callbacks. A file watcher releases standalone subscriptions. Connected startup registers only a denial handler and opens no SQLite database.

After switching, reload the plugin and reopen sessions. Switching back atomically replaces the selection and drops the local bearer. It neither revokes the device nor imports records. A lost connection requires another explicit read. No queue, launch, role change or automatic fallback exists. The operator reader discards a result if the backend changed or the final identity check failed. A successful result describes authorization at the last check. Revocation cannot retract terminal output already displayed.

## Fixture interface for independent verification

Run from the plugin root with Node 22.22 and a new absolute, operator-owned 0700 daemon home per test. Use the public Journal test helper on loopback at revision `e407d2d0f0d8b77823520d0ef4d4fa6c7e6200e3`. Only the native fixture seeds, approves, answers, merges or revokes. Keep all secrets in memory or the disposable home. Inject the following calls into a fixture with `node --experimental-strip-types --input-type=module`.

```js
import { connect, readConnected, switchStandalone } from './server/connected.ts'
const source = await connect(home, s.base, account.name, async code => {
  const r = await s.http('/pair/approve', {
    method: 'POST', token: nativeClientToken,
    body: { pair_code: code, agent_name: 'fixture-reader' },
  })
  if (r.status !== 200) throw Error('Fixture approval failed')
}, async verifiedSource => true) // simulate operator confirmation
const list = await readConnected(home, 'projects')
const detail = await readConnected(home, 'project', project.id)
const view = await readConnected(home, 'mission', mission.id)
switchStandalone(home)
```

Source fields are `endpoint, account, accountId, deviceId`. Reads return `source, scope, refreshedAt` and either `projects`, or `project, mergedFrom, missions, questions, milestones`, or `mission, questions, milestones, conversations`. Records retain `id, num, title` where supplied. Questions include only open questions awaiting the user. Use stable IDs for detail calls. Failed reads throw and never return cached data. A false confirmation cancels selection. Revoke a claimed device in native Matron when finished.

Paseo 0.19.2 exposes only `paseo` on PluginHandlerContext. No trusted viewer identity links a dashboard caller to a Journal account. During connected operation, RPC `dashboard` with input `{}` returns only `{ mode: "connected", scope, state: "denied" }` for every viewer. The operator path is separate. Reload the installed plugin after a backend switch. No test flag enables real dashboard data.

## Verification and follow-up

Use the [fixture setup](phase-5-verification.md) to set `JOURNAL_CHECKOUT` and a temporary `HOME`. Run the following from the plugin root. The installed smoke test creates and stops its own private daemon.

```bash
npm run typecheck
npm test
node --experimental-strip-types --test tests/backend.test.mjs tests/operator.test.mjs tests/tools.test.mjs
node --experimental-strip-types --test tests/connected/*.test.mjs
node --experimental-strip-types --test tests/connected/installed.mjs
git diff --check
```

| Check | Observed result |
| --- | --- |
| Local regression | Typecheck, 73 offline tests including six backend cases, and diff checks passed. The independent clean baseline had 67 tests. The client audit matched three TypeScript generic types only. Fresh and populated standalone homes made zero socket or fetch calls in the instrumented test. |
| Public Journal | Seven explicit checks passed. Two accounts shared display numbers. Native seed totals were 3 projects, 4 missions, 1 question, 1 milestone, 4 mission links and 0 spawn requests. The ordinary reader saw 1 project and 2 missions. The private project, private mission and other account's records returned 404. The integration credential returned 403. Revocation returned 401. |
| Native edits | The operator saw 1 waiting question, then 0 on the first successful project refresh after native closure as answered. Both mission IDs, the milestone and the coordinator matched. A dropped response failed without fallback. A later native status edit and merge appeared under the surviving project ID. The fixture audit counted 0 changes from reads, 3 cumulative native row changes after the answer and 10 after the edit and merge. |
| Installed plugin | Installation and reload reached running on a private loopback daemon with relay off. A pseudo-terminal exercised enrollment and a native client approved the code. Both SDK clients received denial before and after reload. Forged account input and a previous grant failed. A separate socket-based installed smoke test passed, including terminal reads, log checks, zero agents before and after and no Journal traffic from dashboard calls. |
| Local recovery | Restored local project and mission IDs, decisions, binding, pending state and ordered history matched despite a colliding mission number. Old tools, grants, stale actions and a delayed PR reply could not write. An attempt opened during confirmation blocked the switch. No live worker was launched to test callbacks. |
| Review of Agent B findings | The initial delayed project response survived revocation. A final `/me` check now rejects that response. Both the delayed read and the intervening read failed in the regression. Both dashboard headers now wrap. At 390 × 844 their text occupied 358 pixels within 16-pixel margins. Cancellation and account mismatch left two unselected devices in the fixture. The native client revoked them. |

In the earlier UI trial, Chrome used the installed Paseo web assets served locally through Playwright, a fresh profile and a fixture WebSocket. The browser check disabled local network access checks for that profile and restricted app traffic to the loopback fixture. At 1440 × 960 light and 390 × 844 dark, the installed screen showed local data in standalone and an access denial in connected mode. A separate temporary client used the same `NativeDashboard` component with synthetic data only. It showed merged numbers, two missions and one pending question. Refresh exercised the answered, stale, changed-scope, empty, missing-field and denied states. Old content disappeared on a scope mismatch or denial. No native device or real Matron application UI was tested.

**Remaining gate.** Establish a server-verifiable mapping from each Paseo caller to an entitled Matron viewer before exposing any live records. Then repeat the question, return-to-app refresh, interruption, privacy and revocation tests with an authorized viewer and a denied viewer. Keep live dashboard access and any two-way release under separate review.
