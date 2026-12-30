# Testing and packaging

## Running the tests

```sh
node --test --test-concurrency=3
```

These tests create disposable client settings and projects inside the source
folder. Use a short writable path on Windows. The test runner needs PowerShell
on Windows and Git on every platform. A busy machine can exceed the time limit
for shell scans. If a handoff reminder is missed during a Git snapshot, run the
two affected files one at a time.

```sh
node --test --test-concurrency=1 context.test.mjs nested.test.mjs
```

A passing serial run does not establish that a reminder will fire under load.
Sharedex skips incomplete scans. Check the handoff yourself after shell edits
on a busy machine. See [scan limits](maintenance.md#limits).

Use a writable source checkout with Node 24 or newer and Git. The test files run
in parallel. To run one file, use a command such as `node --test scope.test.mjs`.
Tests use directory junctions on Windows and directory symlinks elsewhere.
On Windows, tests share a PowerShell process per test file to run the same
permission checks faster. The dedicated permission tests use the normal CLI.
The lock test supplies a zero timeout. The five `crash-*.test.mjs` files each
stop and restart a disposable CLI at successive write boundaries. Run them
separately on slower machines, for example `node --test crash-install.test.mjs`.

## Inspecting the package

The source is licensed under MIT. The package keeps `"private": true` to prevent
accidental publication to npm. Use `npm pack --dry-run --ignore-scripts` to check its file list.
The allowlist includes the runtime, templates, README, MIT license and package metadata. Keep
`.claude/` and `.context/` out of every distribution. Never archive the whole working folder.
