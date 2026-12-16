# Paseo Matron

Track projects and missions across workspaces. Open Command Center in a workspace and choose **Open Matron for this workspace**, or select **Matron** in the sidebar. On a connected dashboard you can remember a project for its Paseo project, or a specific mission for this workspace. Select **Open** on return. Choices are private to this viewer session. If you had to unlock the dashboard, run the command again to see the workspace label.

Local mode keeps a SQLite Journal on the host. An operator selects a coordinator. That agent can record manual assignments, review results and blockers. A replacement can read the same records.

To read an existing Matron Journal, select Connect remote Journal in Matron or plugin settings. This changes the whole host. Approve the host in Matron and verify its account and device. The connecting client can use the same approval to open its first dashboard within 15 minutes. Dashboard access requires Web Crypto. Other clients and existing connections need separate approval. Dashboard access stays in memory across navigation with no fixed timeout. Sign out to lock it. Reloading Paseo or restarting the daemon also ends access. Each paired device has write permission in Matron. The plugin reads tracker data only. Revoke unused devices in Matron. Switching back restores local records.

The trial used Paseo 0.19.2 and Node 22.22.0 with built-in SQLite. Use an absolute daemon home, a writable data directory and one authority. See the project README for local setup.

The plugin reads agent identity and stores project details, conversation addresses, decisions and evidence links under the daemon home. Connected clients can read the local dashboard. A trusted local operator can record scoped decisions and explicitly start or recover one Ubuntu Codex worker. Dispatch sends the reviewed task to that worker. The plugin checks public pull requests through anonymous GitHub API requests. Matching PR notifications can trigger checks after merge approval. It never merges or launches unattended.

The operator terminal, account, daemon files and Journal must be isolated from agent shells. The trial used simulated operator input and scripted model replies. The separate Coordinator skill uses an operator-supplied address and local preferences.
