# Files and privacy

Sharedex keeps notes on your computer. When a client loads them into a session,
that client may send them to its model provider. Review unfamiliar project files
before allowing hooks to run. Never put credentials into shared notes.

## What changes

The client settings folders default to `~/.codex` and `~/.claude`. The installer honors
`CODEX_HOME` and `CLAUDE_CONFIG_DIR`.

| Location | Changes |
| --- | --- |
| Codex home | A marked block in `AGENTS.md`, three entries in `hooks.json`, and a marked `CLAUDE.md` fallback in `config.toml` if needed |
| Claude home | A marked import of the global `AGENTS.md` in `CLAUDE.md` and three entries in `settings.json` |
| Codex home under `sharedex/` | Hook, helper modules, templates, root configuration, `existing-projects.json`, `install.json` and session state |
| Codex home under `sharedex-backups/` | Local copies of changed files and a manifest for each CLI operation that writes files |
| Project root | Shared rules in `AGENTS.md` and an import in `CLAUDE.md`. These can appear in Git changes. |
| Project `.context/` | Local `HANDOFF.md`, `memory/MEMORY.md`, notes created by agents and a protective `.gitignore` |
| Project `.claude/` | Local `settings.local.json` with the absolute memory directory and a local `.gitignore` |

## Protecting your files

Keep personal rules in the global Codex `AGENTS.md`, outside the marked block.
Keep credentials and personal information out of notes. Protect the backups like the
original settings files. If you use Git for dotfiles, keep private client settings
ignored yourself. Sharedex protects its own two folders under the Codex home.
Each has a `.gitignore` containing `*`. Setup checks every enclosing Git index
and verifies the rules before saving backups or session state. Run `update` to
protect existing folders. Uninstall and rollback leave both guards in place.
Temporary replacements use a separate ignored folder beside the destination,
so an interruption can leave an ignored copy there.

On Windows, replacements preserve the file's access rules. Sharedex
restricts its private folders to the current user, SYSTEM and Administrators.
On Unix, it uses private directories and preserves existing file modes and
ownership. If it cannot apply the permissions, it stops before publishing files.

JSON merges preserve a UTF-8 BOM and CRLF when present.
Indentation can change. Update and uninstall match each client's exact command and
arguments, even if you edited its timeout. A separate command that takes the hook
path as an argument stays intact. Rollback refuses to overwrite later file edits.

## What leaves your computer?

Sharedex makes no network requests or telemetry calls. It reads client files for setup,
hook input, project instructions, local settings, ignore rules, handoff, memory index,
file metadata and Git status and history. It gives the host the handoff and index as
context. **The host may send these to its model provider** or keep them in logs.
Claude's own memory loader and each client's instruction loader operate independently.
The hook cannot prevent those reads. Treat unfamiliar repositories and notes as untrusted.

State contains project paths, hashes, revision information, timestamps, sizes and flags.
It omits raw session IDs, prompts, patches and file contents. Old records expire during
later hook runs after seven days.

## Interrupted operations

Setup uses temporary locks on a local filesystem
that supports hard links. After an interruption, rerun the command. The CLI
recognizes locks left by exited processes, finishes pending runtime changes and
rechecks live client files. Keep the backup folder intact during recovery.

## Git safeguards

At setup and on every load, Sharedex checks every enclosing Git repository,
including those around a linked worktree's main memory. Starting a repository
inside another one leaves the outer repository's tracked files in its index.
Setup checks those indexes before changing project files and verifies the ignore
rules before writing private data. If Git cannot read a repository, the check fails.
Redirected files, unverified worktrees, a repository inside `.context` or a
separate repository governing local settings also block setup and loading.

If the hook warns, stop using the affected notes. For a tracked file, review
the named repository and path. If the file should stay local, run
`git rm --cached -- "relative/path"` there with the reported path. This keeps the
local copy and stages its removal from Git. Review the staged change. Earlier
commits can still contain the file. Repair the ignore rules or run `init` as
needed, then start a fresh session.
An unsafe existing file can still be committed until repaired. Keep a separate backup of
local notes. Forced Git cleanup such as `git clean -x` can erase them.
