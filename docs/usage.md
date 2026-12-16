# Using the Matron dashboard

[Quick start and installation](../README.md#quick-start) · [Connect a remote Journal](../README.md#read-a-disposable-matron-journal)

## Open a mission from a workspace

1. Open an existing workspace on the host where Paseo Matron is installed.
2. Open **Command Center** and choose **Open Matron for this workspace**. In Ubuntu Web, press **Ctrl+K** to open Command Center.
3. On an unlocked remote dashboard, check the Matron account and Journal address. The workspace line shows the Paseo host, project, workspace and last eight characters of the workspace ID. Use the ID to distinguish workspaces with the same name or directory.
4. Choose a Matron project, then a mission. Review its status, questions and milestones. To answer a question, use its number in Matron, then select **Refresh** in Paseo.
5. Close the plugin to return to the workspace. Run the command again from another workspace to see its label.

Open **Matron** in the sidebar for the full list of visible projects without a workspace label.

## Remember a destination for this session

- On a project, select **Remember project for this session** to suggest it across workspaces in this Paseo project.
- On a mission, select **Remember mission for this workspace** to save that exact project and mission together. This choice takes priority, even if you later change or forget the suggested project.

Check the Paseo host, project and workspace, the Matron account and the destination. Select **Save** or **Replace** to confirm. **Cancel** keeps your previous choices.

When you run the command again, select **Open** to go straight to the suggestion or mission. **Choose another** returns to the list. Use **Forget workspace mission** or **Forget project suggestion** to remove just that choice.

These shortcuts stay in this viewer’s memory. Signing out, reloading or changing the connection clears them. If a mission moves or a project merges, choose again. A failed access check locks the dashboard.

## Choose a Journal

**Local SQLite** shows this host’s standalone dashboard. Use the status filters or **Needs attention** to find local missions. The workspace command opens the same local view without contacting Matron. An empty Journal shows **No projects recorded yet.**

**Remote Matron Journal** shows records from a connected account. If the host is already connected, select **Authorize with Matron** on a locked dashboard. Approve the displayed code with **Add Agent** in Matron. Wait for the projects list, return to the workspace and run the command again. The command discards workspace information while the dashboard is locked or still opening.

For a new connection, follow the [host setup steps](../README.md#read-a-disposable-matron-journal). **Switching Journals affects everyone on that host.** It preserves the local SQLite records. Use a disposable account for the trial. Each approval creates a write-capable Matron device, even though the connected dashboard only reads records.

## Troubleshooting

| What you see | What to do |
| --- | --- |
| The command is missing | Check that the workspace belongs to the plugin host and the trial build is running. Use the sidebar if your client lacks workspace commands. |
| The projects list has no workspace label | Run the command again from an active workspace. A copied, reused or expired link cannot restore the label. The one-use lookup expires after 60 seconds. |
| The label disappears after archiving | Open the restored workspace and invoke the command again. Check its ID even if the name and directory look familiar. |
| The dashboard locks after reload or sign-out | Authorize this client again. Access stays in memory while you navigate. Other clients need their own approval. |
| Records look out of date | Check the last refresh time and select **Refresh**. A silent network interruption can take time to detect. |

**Sign out** locks this dashboard. Revoke unused devices in Matron separately. Revoking the host device breaks the connection for everyone on that host.

The [workspace trial](phase-5.3.1-verification.md) covered Ubuntu Web. The MacBook setup and first dashboard read were confirmed separately. The workspace command still needs testing on Mac.
