# Phase 5 implementation workflow

**First release goal** — Open an existing Matron mission in Paseo, answer a question in Matron and refresh Paseo to see the change. The project keeps its original identity and coordinator. Existing standalone users need no account, configuration change or network connection.

The [protocol experiment](connected-journal-probe.md) established what a paired agent can do. It did not establish which Paseo viewers may see the paired account's records. Resolve that before releasing a dashboard. Follow the [architecture decision](connected-journal.md) and [product acceptance cases](phase-5-product-review.md#smallest-next-slice-and-acceptance-criteria).

**Current status.** [Operator verification](phase-5-verification.md) covers 5A and 5B with scripted approval. [Phase 5.1](phase-5.1-viewer.md) demonstrates 5C with separate signed viewer requests, a disposable Journal and scripted approvals. Human verification in the installed UI remains open. Release 1 acceptance is still open.

**Next workflow.** [Phase 5.2](phase-5.2-workflow.md) separates single approval from persistent client access. See the [integration checks](phase-5.2-verification.md) for the in-memory session lifetime and remaining platform checks.

## Original work assignments

| Owner | Scope | Deliverable |
| --- | --- | --- |
| Agent A — plugin integration | Own server, shared contracts, plugin entry points, operator commands and unit tests. Start 5A and 5B. Own final integration. | A reversible backend choice and operator-only reads from public Journal |
| Agent B — independent verification | Own only `tests/connected/` and `docs/phase-5-verification.md`. Start with a disposable public Journal and the shipped standalone baseline. Use the existing test helpers in a separate checkout. | Repeatable two-account fixtures, independent mutation counts, viewer isolation findings and acceptance results |

Keep the UI with Agent A until the response schema and audience are settled. Then a separate UI agent can own `client/`, `index.client.tsx` and dashboard tests against agreed samples. Avoid two agents editing the same files. Keep the existing Phase 4 trial separate. No live customer Journal or changes to the Matron repositories are needed.

## Release 1 — view existing work

### 5A. Prove the access boundary

- Agent A verifies what the installed Paseo server knows about a dashboard caller and how an operator can verify the destination account and device. Agent B independently tests a second viewer, a second Journal account and a private record. Record which checks occur on the server.
- Run the [public pairing probe](connected-journal-probe.md) against the pinned public revision. Use two accounts with overlapping project numbers. Seed two missions, one pending question and a milestone. Capture native IDs, visibility, coordinator and record counts before any plugin reads.
- Decide who can see data. A paired agent credential can write. Keep it server-side and allow only the required reads after enrollment. A host ID, a client-supplied account ID or hiding a UI control cannot establish entitlement.

**Exit** — Document the supported authorization boundary and a negative test. If the audience cannot be restricted, proceed with operator-only reads and synthetic UI samples. Keep remote data out of dashboard RPCs and agent tools.

### 5B. Connect and read as the operator

- Add explicit backend selection per daemon home. Missing configuration keeps SQLite. A broken connected configuration reports an error. Read mode before opening storage in `index.server.ts`, `server/bind.ts` and `server/operator.ts`. Preserve the existing standalone paths.
- Pair a dedicated agent device via the operator terminal and native Matron approval. Confirm the endpoint and account. Test expiry, cancellation and revocation. Keep credentials outside the repository, prompts and logs.
- Read project list, project detail and mission detail using the public API. Define a small response contract for native IDs, titles, status, questions, milestones, source and freshness. Represent unavailable fields explicitly. Keep Matron-only actions in Matron.
- Reject unsafe switches with pending work. Invalidate previous sessions, grants and callbacks on switching. Disable standalone writes, notifications and dispatch in connected mode. Preserve the local database without copying either collection into the other.

**Exit** — Compare operator results to the native fixture. Switch back to standalone and compare original IDs, bindings, history, approvals and pending state. Confirm zero network requests from default standalone mode and zero tracker writes from connected reads.

### 5C. Integrate the dashboard and verify recovery

- After 5A passes, add the connected read response to `shared/dashboard.ts` and render it in `client/dashboard.tsx`. Replace host-only cache identity with a non-secret scope that changes on account, endpoint or backend change. Ignore late replies from a previous scope.
- Show the source and last refresh. Distinguish offline, empty and access denied. Clear revoked data. Refresh when returning from Matron. Offer a verified native link or display the record number.
- Run the question scenario on the installed plugin. Interrupt a refresh, edit in Matron, reconnect, follow a merged project and switch back to local records with the same display numbers. Verify compact and wide layouts. Check that old sessions cannot mutate either backend.

**Exit** — Agent B independently confirms the question disappears after one successful refresh, authorized IDs remain stable, denied viewers receive no data and the native coordinator is unchanged. Record tracker writes and worker starts, both expected to be zero from Paseo. Publish the read-only capability only after these checks pass.

## Release 2 — contribute one milestone

### 5D. Add a single explicit write

Preview the exact destination, summary and links. Map a real participant to its own conversation, join an existing mission, post one progress milestone and leave. Persist the operation identity before sending. Drop a reply and retry only when the original operation can be reconciled safely. Repeat with device replacement, coordinator transfer, native edits, closure and revocation. Ambiguous writes require inspection.

### 5E. Prove independence

Stop Paseo. Continue and close the mission in native Matron. Reopen Paseo and verify the same mission, one attributed milestone, retained native edits, unchanged coordinator and zero new workers. Confirm normal standalone operation after switching back. Record failures before planning managed intake, bidirectional chat or fork-specific automation.

## Verification and release

For each change run focused tests, then `npm run typecheck`, `npm test` and `git diff --check`. The published baseline reported 67 tests. Keep live Journal tests explicit and isolated so standalone tests remain offline. Test plugin installation and reload in a disposable daemon. Report the exact revisions, tested viewers, observed counts, simulated inputs and blockers. Update the roadmap and README only for capabilities demonstrated. Review each release separately before publication.
