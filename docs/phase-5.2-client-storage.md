# Phase 5.2 Wave 1 — Client signing keys

**Recommendation for integration review — keep durable access off on all clients.** Paseo Web could reuse a non-exportable key after restart. A second plugin and another host could also sign with it. A copy of the profile retained signing power after local deletion. No supported Paseo API examined provided the required isolation. A memory-only handoff between settings and the dashboard worked in the web probe while the same plugin instance remained loaded.

This is the client capability probe from the [Wave 1 workflow](phase-5.2-workflow.md) at `57cf0d8`. It tested disposable signatures, with no Matron connection, approval, tracker data or Journal token. It establishes neither independent device revocation nor the end-to-end approval flow.

## Client results

| Client | Signing and lifetime | Isolation and deletion | Durable decision |
| --- | --- | --- | --- |
| macOS Desktop 0.21.5, daemon 0.21.5 | Untested at runtime. Installed app inspected first. | Second profile, host, plugin, deletion and backup untested. | Unproven |
| Paseo Web and daemon 0.19.2, Chrome 149.0.7827.200 on Ubuntu 24.04.4 | Pass for P-256 signing. Browser storage survived reload and restart. | Fresh profile passed. Cross-plugin, cross-host and copied-profile isolation failed. Deletion removed only the stored entry. | Fail |
| iOS and Android | Untested. No disposable native runtime available. | All lifecycle and isolation tests untested. | Unproven |

**Mac blocker.** The routed workspace and checkout matched the requested Mac and commit. The installed app metadata and build reported 0.21.5. Read-only inspection of the packaged `app.asar` found `PASEO_ELECTRON_USER_DATA_DIR` before the instance lock in `dist/main.js` near line 230 and a lock override near line 914. Daemon home and credential lookup use a separate path in `dist/daemon/daemon-manager.js` near line 69. The app also registers URL and notification handlers. Browser partitions in `dist/features/browser-profile.js` do not establish isolation of the plugin renderer. A second launch under the live login could not be shown to leave the existing app and OS integrations untouched. No launch, quit, live app interaction or restart was attempted. Repeat the web matrix in a disposable macOS login or VM with its own daemon and two clean app profiles before making any Desktop claim.

## What Paseo supports

The [plugin reference](https://paseo.sh/docs/plugins/reference.md) and `@getpaseo/plugin` declarations for installed 0.19.2 and published 0.21.5 expose **two settings scopes**. Inspect `dist/settings.d.ts` and `dist/client/{index,contracts,tab}.d.ts`. I checked the 0.21.5 declaration archive against its [npm metadata](https://registry.npmjs.org/@getpaseo%2fplugin/0.21.5) without installing it. No client key generation, isolated signing or key deletion contract appeared there.

- Host settings are shared by authorized clients. Device settings are local JSON preferences. In the 0.21.5 [device store](https://raw.githubusercontent.com/getpaseo/paseo/64cadf189b75995e11d61016ea9b2ec940967a97/packages/app/src/plugins/settings/device.ts), the key contains installation ID and settings ID. The [hook](https://raw.githubusercontent.com/getpaseo/paseo/64cadf189b75995e11d61016ea9b2ec940967a97/packages/app/src/plugins/settings/use-settings.ts) uses AsyncStorage and the app query cache. The [upstream test](https://raw.githubusercontent.com/getpaseo/paseo/64cadf189b75995e11d61016ea9b2ec940967a97/packages/app/src/plugins/settings/device.test.ts) explicitly shares same-ID preferences across hosts. Web 0.19.2 reproduced this with a boolean marker. A different plugin ID and a fresh profile started at the default.
- Panel state is persisted JSON. Screen parameters travel in URLs. None of these surfaces can safely hold a private key. Client plugins run as trusted code. Host-specific RPC routing and cache selection do not isolate browser storage.
- The 0.21.5 [crypto polyfill](https://raw.githubusercontent.com/getpaseo/paseo/64cadf189b75995e11d61016ea9b2ec940967a97/packages/app/src/polyfills/install-crypto-polyfills.ts) supplies random bytes, UUIDs and text codecs when missing. It does not install `crypto.subtle`. Actual mobile signing support remains unknown. A compact browser viewport would not answer that question.

## Real web app probe

The [bundled web app](https://paseo.sh/docs/web-ui.md) loaded temporary client plugins through Paseo's normal install and trust flow. No mock host, simulated React controls or changes to the Matron plugin were used. IndexedDB was a **web-only experiment**, outside the supported cross-platform storage API.

Each successful check signed a new random 32-byte challenge with ECDSA P-256 and SHA-256. Node 22.22.0 independently verified the signature against the public key pinned when that test key was created. The private key reported `extractable === false`, PKCS#8 export raised `InvalidAccessError` and the signature failed against a different challenge. These were local cryptographic checks, without a server challenge protocol.

| Event | Component ref | Plugin entry closure | IndexedDB in the app origin |
| --- | --- | --- | --- |
| Creation on screen | Pass | Pass | Pass |
| Create in settings, open screen, close and reopen | Missing on new mount | Pass | Pass |
| CLI plugin reload | Missing | Missing | Pass |
| Stop and restart disposable daemon, reconnect in same page | Already absent | Pass, same instance observed | Pass |
| Page reload, then full Chrome close and reopen with same profile | Missing | Missing | Pass |
| Second clean profile, same host | Missing | Missing | Missing. Its own key failed verification against the first key. |
| Different plugin on same host, then another host in same page | Missing | Missing in other instance | **Both signed as the first key.** Same plugin ID on a different host also signed. |
| Delete database entry while holding key | No claim | Held key still signed | Lookup failed immediately and after restart. |
| Copy closed profile before deletion, open copy after deletion | Untested | Untested | Copy still signed on the same OS login. |

Chrome sync was disabled. No cloud sync, OS backup, cross-machine restore or hardware binding was tested. The profile copy demonstrates a local restore risk. No private bytes had to be exported. A different database name per host would be a naming convention accessible to other trusted code in the same origin.

## Repeat the checks

1. Use a private temporary directory and two empty daemon homes. Follow the [installed test](../tests/connected/installed.mjs) for isolated `HOME`, `TMPDIR`, `PASEO_HOME`, `CODEX_HOME` and offline npm. For each new home set `pluginsEnabled` and `features.webUi.enabled` true, relay, dictation and voice off, and a distinct unused loopback port. Allow only the first app origin in the disposable hosts' `daemon.cors.allowedOrigins`. Pass `--home` explicitly. Verify each home, listener, server identity and disabled relay with `daemon status --json` before plugin operations or shutdown.
2. In temporary client-only plugins register the same component with `addScreen` and `addSettingsScreen`. Give the entry closure and each mount different random labels. Use `useSettings` with `scope: "device"` and a default-false marker. Typecheck each probe before `plugin install` or `plugin reload`. Install one ID on both hosts and a second ID on the first. Use only disposable keys.
3. On a button press call `crypto.subtle.generateKey({name:"ECDSA", namedCurve:"P-256"}, false, ["sign","verify"])`. Keep the pair in a ref and the entry closure. Independently store the pair by structured clone in IndexedDB using one agreed database, store and record name across probes. Wait for transaction completion. For each source separately, use a fresh challenge, export only the raw public key and verify as above. Never substitute a newly generated key on a miss.
4. Use Playwright Core 1.66.0-alpha-2026-11-18 with Chrome persistent contexts in distinct temporary directories. Open the first host's web UI, connect directly to each loopback host and allow only the probe plugins. Exercise the table, selecting hosts by port. Change the marker on one host and read it on the other. Close Chrome before copying its disposable profile. Delete the record in the original, retry with the retained handle, restart and compare with the copy. Close contexts, stop only verified disposable daemons and remove temporary data.

## Boundary for a future decision

Keep [Phase 5.1](phase-5.1-viewer.md) as the baseline. The [screen](../client/dashboard.tsx) drops its [signer](../client/proof.ts) on unmount and remounts on host or scope change. The [server](../server/viewer.ts) bounds approved sessions to 15 minutes. A retained client key alone cannot extend that session.

For a memory-only trial, hold a signer inside one plugin entry closure, tied to the selected host and intended connection. Require a verified handoff through the actual scope change. That transition remains untested. If the two surfaces cannot share the instance, start from the dashboard alone. Clear on cleanup, sign-out or a different connection. Lock on failed checks or missing crypto. Expect reapproval after key loss or session expiry. Preserve signed counters, scope and identity checks, read-only tracker access and server-only Journal credentials.

For durable access, request a Paseo API that creates or opens a non-exportable P-256 key, returns only its public key, signs a fresh challenge and deletes the key while invalidating outstanding handles. Paseo must derive and enforce the calling profile, server and plugin identity, with separate connection slots. Require documented restart, removal, backup and sync behavior, and refuse unsupported isolation. Local deletion cannot invalidate copies. Server revocation must still reject every copy and active session for that enrollment.
