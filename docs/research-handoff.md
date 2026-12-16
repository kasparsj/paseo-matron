# Agent handoff for dispatch recovery

**Question** — Can a single Ubuntu plugin bind one worker before sending the task, then recover after a lost reply on Ubuntu and on the Mac? Return a separate answer for creation, prompt delivery and event visibility on each route. An explicit unresolved state is acceptable when the evidence is inconclusive.

Read [runtime evidence](paseo-runtime.md), [Bridge behavior](bridge-findings.md) and [the trial](manual-trial.md). Save the investigation as `docs/dispatch-results.md`. Keep experimental code in a disposable directory. Record versions, reproducible steps, sanitized observations and unresolved cases. Do not copy tokens, private messages or host addresses into the report.

## Establish controls

1. Record each checkout's branch, commit and dirty paths. Compare the private default branch and launch-approval revisions by commit, without switching the working copies. The December handoff (`matron-journal-private/docs/matron-handoff-2026-12-14.md`) reports duplicate consent under version skew. Check the Journal tests (`matron-launch-approval-journal/test/project-continuation-http.test.js`) for the corresponding assertion and record the precise trigger. Run the focused Bridge fixture from the findings and count consent records, attempts and bound workers independently. Never infer deployed versions from a checkout.
2. Repeat the local receipt test. Extend it with a successful fake resource, restart after the receipt is written and replay an identical request. Then change one field under the same key. Require one allocated identity and a conflict for the changed request. Distinguish a known failure before allocation from an unknown outcome.
3. For live checks use only authorized disposable daemons, workspaces and provider accounts. Do not disrupt the active daemon, change host registrations, deploy Matron or merge a PR. If a route lacks a test environment, complete the isolated checks and mark that route untested.

## Run the same matrix locally and remotely

Start with only the origin plugin. Use a unique attempt per case and an echo-only task containing a random marker. Capture the target's independent agent and timeline counts before and after each case. Drop replies at the test caller so the destination can finish normally. Simulate restart by replacing the test controller and reopening its store.

| Experiment | Observation required |
| --- | --- |
| Resolve the target and create without a prompt using a stable key and explicit workspace | Correct destination, one worker, zero task turns before durable binding. Record whether caller-selected IDs work. |
| Drop the create response and repeat the identical keyed call after recovery | Same worker and no extra prompt, or an explicit uncertain state with no further dispatch. Check concurrent calls too. |
| Revoke approval between binding and task send | No task turn. A replacement coordinator sees why the worker is idle. |
| Send the marker once, lose the response, recover from history | Count actual user messages and started turns. Verify whether a stable message identifier survives. Do not resend to resolve ambiguity. |
| Complete, cancel, fail and request a harmless permission in separate cases | Record origin hooks, target hooks if observable, callback recipient and final status independently. Compare with a fresh status read after a missed callback. |
| Repeat recovery while the test route is unavailable, then restore it | No replacement worker, no stale approval use, no lost pending change. Check whether a target plugin is necessary only if origin reads leave a specific gap. |

## Decision rule

Recommend automatic dispatch only on routes with verified destination identity, recoverable creation, a durable binding before the first task, and evidence that prevents duplicate prompt delivery. If creation works but delivery is uncertain, keep manual reconciliation for that boundary. If events are missing but reads are reliable, test bounded polling before proposing another installation. Report each case as passed, failed or untested with counts and evidence. Stop once each route has a supported recommendation or a named blocker.
