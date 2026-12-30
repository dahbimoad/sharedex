# Maintenance and troubleshooting

## Check, update or undo

Run these from the Sharedex folder. For updates, get the new source first. If you cloned from GitHub and have no local edits, run `git pull --ff-only` before `node cli.mjs update`. Review the preview and check hook trust again after the update.

Keep the source folder for managing the installation.
When invoked from a marked project, `status`, `doctor` and `update` also print the
current project path. Use the full path to `cli.mjs` from another directory.
If the `sharedex` command is on your PATH, use it in place of `node cli.mjs` in any example.

| Command | Result |
| --- | --- |
| `node cli.mjs status` | Show installation location, roots, approved projects and inventory count |
| `node cli.mjs doctor` | Check Git, runtime files, hook entries, global import and target, inventory and roots. Verify Codex trust manually in the client. |
| `node cli.mjs update` | Preview and apply the version in this folder |
| `node cli.mjs uninstall` | Remove managed client entries, blocks and installed files. Leave project files, notes, backups and residual state alone. |
| `node cli.mjs rollback "backup-folder"` | Use the exact folder printed by a prior operation. Restore its original files after verification. Refuse changed destinations or damaged copies. |
| `node --test --test-concurrency=6` | Run the tests in temporary test folders |

Uninstall stops the hooks and can leave an empty Claude home.
Rolling back project initialization can leave empty `.claude` and `.context/memory`
folders. It can remove unchanged
files that initialization created. It undoes that project's approval without revoking
other approvals. The preview identifies ignore files kept to protect remaining
notes or local settings. Back up any notes you want to keep.
Neither uninstall nor rollback removes trust decisions from the clients.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| The installer rejects a root | Pick an existing parent directory outside any Git checkout. Choose a folder such as `D:\Projects` instead of the entire drive or your home directory. |
| An older project has no handoff | Run `node cli.mjs init "path/to/project"` from the Sharedex folder. This writes files immediately and creates a backup. |
| The installer detects earlier private hooks | Stop and keep the existing setup. Sharedex cannot migrate those hooks or install alongside them. |
| The CLI works but the app does nothing | Run `node cli.mjs doctor`. Restart the app, check that the app can find Node and Git, and review the three hook commands in Codex. |
| A privacy warning appears | Stop using the affected notes. Check [Git safeguards](privacy.md#git-safeguards) before opening a fresh session. |
| An operation was interrupted | Keep the backup folder intact and rerun the same command. In Docker, use `--init` to let the container reap stopped processes. |

## Limits

- We haven't tested replacing a file whose owner changed on Windows.
- Small models can misjudge instructions. Check the handoff and decisions.
  The reminder asks for project rules only and excludes global rules.
- An outside edit can look like a shell edit. A cancelled edit can trigger a reminder.
  Stop requests one numbered follow-up for pending work. It skips active continuations.
- The hook sends up to 6,000 characters per note and 16,000 total per context response.
  Shell scans have a 175 ms budget, a 3,000-entry limit and a 512 KiB Git output limit.
  Slow, incomplete or ignored changes may be missed. Git checks and setup take extra time.
- Use ordinary UTF-8 files and strict JSON. Ignore files must be plain UTF-8 without a BOM.
  The installer only checks a limited subset of TOML. If the fallback key is ambiguous
  or conflicts, it warns, leaves `config.toml` unchanged and continues the install.
  Quoted, escaped, dotted and inline forms may need manual review. Modified Sharedex
  files and rules blocks can prevent updates.
