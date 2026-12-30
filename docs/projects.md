# Project setup and scope

Run the commands in this guide from the Sharedex folder. A **root** is a parent
directory that holds projects. A **project** is a single folder where you work.

## Multiple roots

For a repeatable install, supply one `--root` per parent folder. Replace both
examples with real folders before running this command.

```sh
node cli.mjs install --root "../projects" --root "../experiments"
```

You can add another root later by running install again. The installer shows
a preview. The optional `--yes` flag skips confirmation and requires an explicit
root on first install.

## New and existing folders

Installation records existing child folders, including empty ones. The whole subtree
of each is protected. Installation never writes inside projects. An update keeps the
inventory. Running install with an additional root inventories only that new root.

- Open a newly created folder under a root. The first supported edit starts setup.
  Codex uses `apply_patch`. Claude Code uses Write, Edit or NotebookEdit.
  Starting a session in an empty folder also lets Stop detect files created by a shell.
- An unmarked folder qualifies if it is empty or is a non-shallow Git repository with
  no commits or just one commit from the last seven days. This can include a recent
  clone or a folder used for one file. A nonempty generator output without Git
  usually needs manual setup.
- A project with the shared marker in `AGENTS.md` can load existing notes.
  A newly cloned marked project can recreate missing local files. An inventoried
  project needs manual setup for any repair.
- To opt in an older project, run `node cli.mjs init "../projects/example"`
  with the actual project root. This explicit command runs immediately and saves
  a backup before changing files. It keeps existing instructions and notes.
  It records the physical path in `approvedProjects`. Hooks work there and in its
  subfolders, even in an inventoried folder or outside the roots. Approval excludes
  parents, siblings and separate Git checkouts. An approved project cannot be or
  contain a configured root. Hooks require the shared marker in `AGENTS.md` before
  using an approval. If you move a project outside the roots, run `init` at its new location.
- Set up the main checkout first. Linked Git worktrees use the main memory directory
  and their own handoffs. Each checkout must be under a root or approved. After
  a move, the hook can repair local settings and an unchanged generated pointer.
  It refuses edited pointers and pointers copied into independent checkouts.

## When do notes enter the session?

Within the configured scope, the hook walks up the physical path and stops at
the nearest shared marker in `AGENTS.md` or Git checkout. If that checkout has
no marker, the hook never loads notes from a project above it. A package with
its own `package.json` still belongs to the surrounding project unless it has
its own marker or Git checkout.

At startup, the hook offers the current project's handoff and memory index.
The outer project's shell scan skips nested projects. A supported edit targeting
a nested project can still prompt a reminder for that project's own handoff.
These boundaries govern this hook. Clients can load instructions independently.

On the first supported edit, the session's working folder determines what it receives.

- In the target project, it supplies the notes if they haven't already loaded.
- In another project, even an inventoried one, it gives only the target's handoff path.
  The Stop reminder still covers edits there.
- In a general folder such as the user's home or Desktop, it loads the target's notes by
  default. Outside configured roots it recognizes approved projects, Git repositories,
  instruction files and common project manifests. An unmarked folder without such
  evidence can look like a general folder.

To limit note loading to the target project, change `"loadFromGeneralFolders": true`
to `"loadFromGeneralFolders": false` in `sharedex/config.json` under the
Codex home. Leave the other fields intact. The next edit from a general folder gets
a handoff path only. This cannot remove notes already in a conversation.
