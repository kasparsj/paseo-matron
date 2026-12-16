# Paseo Matron

Track projects and missions across workspaces. Open Matron in the sidebar to see checks, evidence, questions and the next step for each mission.

One Ubuntu daemon keeps a SQLite Journal. An operator selects a coordinator. That agent can record manual assignments, review results and blockers. A replacement can read the same records.

The trial used Paseo 0.19.2 and Node 22.22.0 with built-in SQLite. Use an absolute daemon home, a writable data directory and one authority. See the project README for local setup.

The plugin reads agent identity and stores project details, conversation addresses, decisions and evidence links under the daemon home. Connected clients can read the dashboard. A trusted local operator can record scoped decisions and explicitly start or recover one Ubuntu Codex worker. Dispatch sends the reviewed task to that worker. The plugin checks public pull requests through anonymous GitHub API requests. Matching PR notifications can trigger checks after merge approval. It never merges or launches unattended.

The operator terminal, account, daemon files and Journal must be isolated from agent shells. The trial used simulated operator input and scripted model replies. The separate Coordinator skill uses an operator-supplied address and local preferences.
