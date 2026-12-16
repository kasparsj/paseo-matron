# Public Bridge source comparison

**Public Phase 1 build, 16 December 2026.** The ten files listed below replaced the private snapshot before publication. The [original experiment](standalone-probe.md) records the historical baseline. The [source and license](../server/bridge/README.md) accompany the plugin.

All ten files matched the pinned public commit byte for byte. `npm run typecheck` and all 24 tests passed. The plugin ran before and after reload on an isolated Ubuntu daemon. An independent Journal read recovered the same project ID, three missions and the blocked migration. The earlier browser and scripted provider trial was not repeated for this snapshot.

Compared the 18 Bridge files from private revision `62b61530c357` with [public Bridge at 08efbbd](https://github.com/Matronhq/matron-bridge/tree/08efbbd4b9a886f4442f4cdd137aecbde42deec3). Ten matched byte for byte, seven differed and one was absent. The ten files retained in the final test are the files needed by the public handlers, a different set from the ten identical files.

## Isolated test

1. Copy the in-progress plugin source, configuration and tests to a temporary directory, using the existing installed dependencies. Replace the 17 available files with their public versions. Keep the private intake schema for this control. Typecheck and all 21 tests passed.
2. Remove the private `project-continuation-schema.js` import and its extra parse call in `server/journal.ts`. Preserve the existing `intake.parse` in the same method and `validateGraph`. The plugin already checks title, key, check and dependency shapes and limits in `shared/model.ts`. The public project handlers also drop the dependency on Matron's spawn code.
3. Keep only the following public files from `lib/` under `server/bridge/lib/`. Compare each byte for byte with the pinned checkout. Run `npm run typecheck` and `npm test`. Both passed, with 21 of 21 tests passing. The retained files total 2,426 physical lines versus 4,157 in the original probe.

```text
convo-status-format.js  integration-text.js  missions-format.js  missions-tools.js
peer-text.js            person-ref.js        projects-format.js  projects-tools.js
session-status.js       sharing-format.js
```

## Phase 2 migration checklist

- [x] Record the current test results and add coverage for invalid keys, duplicate or cyclic dependencies, size limits and tool errors. Compare the same inputs and outputs before and after the switch.
- [x] Pin `https://github.com/Matronhq/matron-bridge.git` at `08efbbd4b9a886f4442f4cdd137aecbde42deec3`. Add a refresh script that copies only the ten listed files from that revision, verifies their contents and reports unexpected imports. Keep the files in the plugin so installs need no Git access. Record provenance and retain the applicable license and notices.
- [x] Replace the private copies, remove the eight superseded files and drop the duplicate schema call as described above. Keep validation and any necessary compatibility changes in Paseo-owned code. Confirm the plugin can build without a private checkout.
- [x] Run `npm run typecheck` and `npm test` against the current suite. Verify the refresh is repeatable with no changes. On a disposable Ubuntu daemon, load the plugin, exercise intake, list, detail and update, then reload and verify the same records and blockers. Use a disposable database.
- [x] Record the pin, commands, results and any differences in the roadmap. Resolve regressions before enabling the new dispatch path. Keep real dispatch manual until the separate route checks pass.

## Maintenance

Record the source URL, exact commit, file list and license alongside the included files. Refresh only from a reviewed commit, compare the affected exports, check for new imports, and repeat typecheck, tests and a plugin load check. The upstream package entry is the Bridge application. The selected internal files can change between revisions.

## Phase 2 checks before dispatch

Run these commands from the checkout with Node 22 and Git. The refresh uses a temporary repository and the public URL above. It checks the commit, license and per-file imports before writing. The check mode only compares. The executable sets the Node flags for parsing ES module imports.

```bash
scripts/refresh-bridge.mjs --check
scripts/refresh-bridge.mjs
scripts/refresh-bridge.mjs
git diff --exit-code -- server/bridge
npm run typecheck
npm test
```

On Ubuntu the initial suite passed 24/24. Both refreshes verified ten files and changed zero. In a disposable copy, check mode identified a changed file and refresh restored just that file. Removing an expected import from the allowlist stopped the refresh before writes. The license matched. No private checkout was used.

The expanded suite passed 27/27 and typecheck passed. The same four tool contract tests passed against an archive of public Phase 1 at `2f6e52a` and the refreshed tree. They include all seven operations, conflicting keys, missing records, stale revisions and replay. The recorded [historical probe](standalone-probe.md) expected 400 for a blank title and 404 for an unknown session. Both matched. We did not rerun private code. One extra boundary test exposed a gap. Duplicate edges were accepted. Intake now rejects identical edges while allowing distinct checks on one parent. Invalid keys, cycles, duplicate keys and oversized plans failed atomically. The maximum valid sizes passed.

A separate copy ran on a disposable Paseo 0.19.2 daemon with its own home, Unix socket, empty workspace, relay disabled and a scripted [direct provider](https://paseo.sh/docs/plugins/providers.md). Bind the provider agent by its preselected ID before creation. Use its injected Paseo MCP server for the seven operations plus three-mission intake. Compare lists with the dashboard RPC. Repeat the identical calls and keys after typecheck and plugin reload.

Both runs listed six tools. All eight successful responses matched across reload, including IDs, ordered project history, the renamed follow-up and the blocked migration. Both runs rejected unknown mission, stale edit, approval injection and malformed mission key. Plugin status was running before and after reload. Only synthetic data and the public source tree were used.
