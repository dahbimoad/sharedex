# Sharedex

**Start a task in Claude Code and pick it up in Codex, or go the other way.**

Sharedex gives both tools the same project rules, a short handoff, and a list of
decisions. They live in plain Markdown files on your computer. You can read and
edit them yourself.

For example, you fix a CSV import in Claude Code. The handoff records which
checks passed and that duplicate rows still need attention. When you open Codex
in the same project, it can pick up that next step without the original chat.

[Install](#install) · [Try it](#try-it) · [How it works](#how-it-works) · [Privacy](docs/privacy.md) · [Troubleshooting](docs/maintenance.md#troubleshooting)

## Install

You need **Node.js 24 or newer** and **Git** on your PATH. On Windows, Sharedex
also uses Windows PowerShell. There are no npm dependencies. Automated tests
have run on Windows and Linux. macOS is unverified.

### 1. Get Sharedex

Run these commands in a folder where you keep tools.

```sh
git clone https://github.com/dahbimoad/sharedex.git
cd sharedex
node cli.mjs install
```

### 2. Choose where your projects live

Enter an existing **parent folder** such as `D:\Projects` or `/home/alex/projects`.
It must be outside any Git repository. Enter one path per line, then press Enter
on a blank line. Review the proposed changes and type `y` to apply them.

The installer backs up the settings it changes. It records which project folders
already exist and leaves their contents alone. Keep the Sharedex folder for
updates and removal.

### 3. Check the installation

```sh
node cli.mjs doctor
```

Restart your coding apps. In Codex, open `/hooks` or **Settings → Hooks**.
Review and trust the Sharedex commands for `SessionStart`, `PreToolUse`, and
`Stop`. The doctor command cannot verify this step. In Claude Code, review any
import prompt and use `/memory` to check the loaded instructions.

If the installer detects older private context hooks, it stops. See
[troubleshooting](docs/maintenance.md#troubleshooting) before making changes.

## Try it

**New project** — Create an empty folder inside your chosen parent folder.
Open it in Claude Code or Codex and ask the agent to create a small file using
its editing tool. Sharedex sets up the project on the first supported edit.

**Existing project** — From the Sharedex folder, run the following command
with the path to the project itself. It creates a backup and applies changes
immediately. It preserves existing instructions and notes.

```sh
node cli.mjs init "D:\Projects\my-app"
```

**Check the handoff** — Ask the first agent to record what changed and what
is left to do. Open the same project in a fresh session with the other tool and ask it to summarize the handoff.

> What did we finish, and what should we do next?

Compare the answer with `.context/HANDOFF.md`. If the file is missing, see
[project setup](docs/projects.md) and [troubleshooting](docs/maintenance.md#troubleshooting).

## How it works

| File | What it does |
| --- | --- |
| `AGENTS.md` | Holds the project's rules and commands. |
| `CLAUDE.md` | Imports the shared rules into Claude Code. |
| `.context/HANDOFF.md` | Records the current task, checks, blockers, and next step. |
| `.context/memory/MEMORY.md` | Links to notes about decisions that apply across sessions. |

When you open a project, a hook gives the agent the handoff and memory index.
After edits, another hook can remind the agent to update the notes. The agent
writes the summary. Sharedex does not copy chat transcripts between apps.

### Can I use it on another computer?

Yes. Install it once on each machine. Sharedex has **no built-in cloud sync**.
The local `.context/` folder is ignored by Git, so cloning a project alone will
not bring its handoff or memory. Keep a separate private backup of those files.

### What stays private?

Sharedex makes no network requests. Your coding app may send the notes it loads
to its model provider. Keep credentials and sensitive data out of notes.
Review project rules before committing them. See [files and privacy](docs/privacy.md)
for the settings Sharedex changes and the files it keeps local.

## Manage Sharedex

Run these commands from the Sharedex folder.

| Task | Command |
| --- | --- |
| Show configured folders | `node cli.mjs status` |
| Check the installation | `node cli.mjs doctor` |
| Update a clean Git clone | `git pull --ff-only` then `node cli.mjs update` |
| Remove the hooks and keep project notes | `node cli.mjs uninstall` |

See [maintenance and rollback](docs/maintenance.md) for recovery steps and
[testing and packaging](docs/testing.md) for contributor instructions.

## License

[MIT](LICENSE)
