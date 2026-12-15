# Coreutils Bash for DeepSeek Harness

[简体中文](README.md) | [English](README.en.md)

This bundle adds native Bash backed by Microsoft Coreutils to DeepSeek Harness (DSH) on Windows while retaining official PowerShell capabilities. The standard/ptc/cordis presets expose both one-shot `bash` and `pwsh`; minimal exposes persistent Bash and PowerShell.

## How it works

The bundle hooks into DSH's standard composition through a [cordis.patch.yml](cordis.patch.yml) patch layer:

- It keeps the root `pwsh-sandbox` executor (`@deepseek-ai/dsh-pwsh-sandbox`) for permission-presets. Each executable Agent preset mounts two separate `shell` isolation groups: official `pwsh-sandbox` + `tool-pwsh`, and this package's `coreutils-bash-sandbox` + `tool-bash`. The providers never share a `ctx.shell` scope, including concurrently retained preset generations. Each tool retains its own sandbox and approval semantics.
- It rewrites the shell rows of `standard`, `ptc`, `cordis`, and `minimal`: the first three expose both one-shot tools, while minimal exposes two persistent tools backed by distinct Bash and PowerShell PTY backend types.
- It registers a `coreutils-bash` backend into the persistent terminal group (`optional-persistent-terminals`, from the official terminal bundle); when that bundle is not selected, the insert is skipped with a warning and everything else keeps working.
- Only Bash child processes get the runtime directories prepended to `PATH` — by default the GNU find shim directory first, then the Coreutils and Bash directories — plus `DSH_COREUTILS_BASH=1` and `DSH_COREUTILS_BIN`; native pwsh command resolution is left unchanged.
- By default (`findProvider: 'gnu'`) the GNU `find.exe` shipped next to bash is copied into a one-file directory under the system temp folder and placed first on `PATH`. uutils find expands `-name` wildcards itself on Windows, so plain `find . -name '*.txt'` always fails; only that binary is shadowed and every other utility still resolves to Coreutils. Set `findProvider: 'coreutils'` to keep pure Coreutils behavior.

Existing Harness sandbox modes, approvals, timeout budgets, output limits, cancellation, and process cleanup remain active.

## Prerequisites

- Windows (this bundle is only meaningful on Windows).
- Git for Windows or MSYS2, providing `bash.exe`.
- Microsoft Coreutils, installed for example with `winget install Microsoft.Coreutils`.
- `pnpm` on `PATH` when installing through the CLI standard flow.

Microsoft Coreutils supplies native Windows utilities such as `ls`, `cat`, `grep`, and `find` (uutils-based); it is not a Bash interpreter. The bundle therefore requires both components and never silently falls back to PowerShell.

## Installation

This bundle is a standard DSH third-party bundle (`package.json` declares `dsh.bundle.patch`) and installs through DSH's standard installation flow:

All of the following use the same standard installation flow and are equivalent:

- **Desktop app / Web UI**: the sidebar **Plugins** page → install, entering an install spec — one click.
- **Agent tool**: ask the agent to call `plugin_manager` `install_bundle`.
- **CLI**: `dsh plugin add <spec>` (or `dsh plugin --profile <name> add <spec>`).

Installation from [npm](https://www.npmjs.com/package/dsh-coreutils-bash) is recommended. Enter `dsh-coreutils-bash` in the plugin installation page, or run:

```bash
dsh plugin add dsh-coreutils-bash
```

Without a version, this installs npm's `latest` release. To pin a version, run:

```bash
dsh plugin add dsh-coreutils-bash@2.2.0
```

Supported install specs:

| Form | Example |
| --- | --- |
| npm (recommended, latest) | `dsh-coreutils-bash` |
| npm (pinned version) | `dsh-coreutils-bash@2.1.0` |
| Local directory (absolute path) | `D:\github\dsh-coreutils-bash` |
| GitHub repository | `github:fqscfqj/dsh-coreutils-bash` |
| Git URL | `git+https://github.com/fqscfqj/dsh-coreutils-bash.git` |

GitHub / Git URL installs follow the repository's default branch and may include changes not yet published to npm.

Installation enables the bundle by default. Installation and selection affect every session in the profile; `plugin_manager` tool operations require `danger-full-access` or per-call approval. If the dependency already exists (for example previously wired in by hand as `link:`), the standard install reports `already-installed`; remove it first and install again to run the full flow.

Additional notes:

- Installing from a local directory wires the package in with pnpm `link:`; the peer-dependencies WARN in the install log is expected — those peers are provided by the DSH runtime itself. GitHub / Git URL installs are copy installs and do not emit the warning.
- Installation affects the whole profile. Follow the host's `application` status and `nextStep`; `applied` does not require a restart.

### Verify the installation

In any session's Bash tool run:

```bash
echo "$DSH_COREUTILS_BASH"; command -v ls; ls --version; command -v find; find --version
```

Expect `DSH_COREUTILS_BASH=1`, an `ls` resolved inside the Coreutils directory, an `ls (uutils coreutils) …` version line, and — with the default `findProvider` — a `find` resolved inside the temp shim directory reporting `find (GNU findutils) …`.

## Configuration

The default resolver checks common Git for Windows, MSYS2, and Microsoft Coreutils locations (`C:\Program Files\Git`, `C:\msys64`, `C:\Program Files\coreutils`, `%LOCALAPPDATA%\Programs\coreutils`, scoop, and `PATH`). When an installation uses a nonstandard location, override the following fields on the plugin row:

### Executor (`dsh-coreutils-bash/executor`)

| Field | Default | Description |
| --- | --- | --- |
| `cwd` | `process.cwd()` | Command working directory |
| `timeoutMs` | `120000` | Per-command timeout |
| `maxTimeoutMs` | `600000` | Timeout ceiling |
| `maxOutputBytes` | `64000` | Output truncation threshold |
| `maxSpillBytes` | `67108864` | Spill file cap |
| `graceMs` | `3000` | Termination grace period |
| `bashPath` | auto-resolved | Full path to `bash.exe` |
| `coreutilsPath` | auto-resolved | Path to the `coreutils.exe` executable; set explicitly for nonstandard locations |
| `coreutilsBinPath` | auto-resolved | Coreutils command directory; must contain `ls.exe`, `cat.exe`, `grep.exe`, `find.exe` |
| `findProvider` | `gnu` | `gnu`: shadow Coreutils `find` with the GNU find shipped next to bash (uutils `-name` is broken on Windows); `coreutils`: keep pure Coreutils |

### Terminal backend (`dsh-coreutils-bash/terminal`)

Besides the same `bashPath` / `coreutilsPath` / `coreutilsBinPath` / `findProvider` overrides:

| Field | Default | Description |
| --- | --- | --- |
| `backendType` | `coreutils-bash` | Backend name registered with `ctx.terminals` |
| `shellDialect` | `bash` | Only `bash` is supported |
| `shellPath` / `shellArgs` | derived from the runtime | Override the shell command and arguments |
| `rows` / `cols` | `40` / `160` | Initial PTY size |
| `scrollbackLines` / `scrollbackMaxBytes` | `10000` / 4 MiB | Scrollback buffer |
| `maxReadBytes` | `262144` | Per-read cap (must not exceed the scrollback byte cap) |
| `pollIntervalMs` / `exactProbeAfterMs` | `50` / `150` | Readiness polling |
| `idleSilenceMs` / `handoffGraceMs` | `3000` / `500` | Silence and handoff grace |
| `promptTailGraceMs` | `0` | Prompt-tail tolerance |
| `timeoutMs` | `30000` | Startup readiness timeout |
| `disposeGraceMs` | `3000` | Disposal grace period |

## Behavior

- `standard`, `ptc`, and `cordis` expose both one-shot `bash` and `pwsh`; each call starts a fresh process.
- `minimal` exposes persistent `bash` and `pwsh`: cwd, variables, functions, and imported modules persist independently in each shell. They do not share process-local state.
- `chat` stays exactly as the host ships it: it has no shell tools, and this bundle only rewrites the shell rows of the other four presets.
- On Windows the official persistent terminal panel prefers `pwsh`, then `powershell`. This bundle registers a separate backend named `coreutils-bash`; it does not change the panel's preferred shell.

## Preserving PowerShell capabilities

Use native PowerShell syntax directly in the `pwsh` tool, without a Bash parsing layer. Object creation, filtering, and property access remain in one PowerShell pipeline:

```powershell
1, 2, 3 | ForEach-Object { [pscustomobject]@{ Value = $_; Double = $_ * 2 } } |
  Where-Object Double -gt 2 | Select-Object Value, Double | ConvertTo-Json -Compress
```

Cmdlets, modules, Windows paths, `$env:NAME`, the registry provider, and object pipelines within PowerShell remain native PowerShell features. This bundle does not translate them to Bash or reimplement the PowerShell executor.

The native DSH boundaries still apply:

- One-shot `pwsh` uses `-NoProfile`; explicitly `Import-Module` when needed. Use minimal's persistent `pwsh` or the official PowerShell terminal for cross-call state.
- Read-only ConstrainedLanguage restricts non-core .NET types, `Add-Type`, COM, and reflection. Workspace-write and host policy may also restrict operations. Keeping pwsh does not bypass sandbox policy or grant administrator privileges.
- Bash/PowerShell process boundaries carry bytes/text rather than live objects; explicitly use `ConvertTo-Json` and `ConvertFrom-Json` for structured interchange.
- Older or Bash-only sessions can still explicitly launch a child: `pwsh.exe -NoLogo -NoProfile -NonInteractive -Command '$items = 1, 2, 3; $items | ForEach-Object { $_ * 2 }'`. Outer single quotes prevent Bash from expanding `$`; use `-File` with Windows paths or UTF-16LE Base64 `-EncodedCommand` for complex scripts. A child does not retain pwsh state and remains subject to its parent's sandbox. Do not switch shells to retry a denied operation.

Use Bash for regular commands and Coreutils, and `pwsh` for native Windows operations or PowerShell object processing. No provider dialect switching or disabling this bundle is needed.

## Troubleshooting

When resolution fails, the executor throws a diagnostic listing the `bash.exe` candidate paths it checked, the Coreutils command directories it checked, and installation guidance. When you see it:

1. Confirm `bash.exe` runs directly from Git Bash/MSYS2.
2. Confirm the Coreutils command directory contains `ls.exe`, `cat.exe`, `grep.exe`, `find.exe`.
3. Set `bashPath`, `coreutilsPath`, or `coreutilsBinPath` explicitly on the plugin row.

The repository ships two self-check scripts (Node.js required):

```bash
node scripts/test-resolve.mjs   # verify runtime resolution and a real bash run
node scripts/probe.mjs          # probe the bash + Coreutils pairing under a controlled PATH
```

## Windows notes

Bash commands use Bash syntax and Git Bash/MSYS2 path conventions. Microsoft Coreutils follows Windows ACL and process semantics, so POSIX signals, `/dev/null`, Unix permissions, and every GNU utility should not be assumed to behave exactly as on Linux.

Additional verified quirks:

- uutils `find` expands `-name`/`-path` wildcards itself (a Windows convention), so `find . -name '*.txt'` fails with `unknown predicate`; `-iname` is unaffected. The default `findProvider: 'gnu'` shadows `find` with GNU find to avoid this. `find`/`grep -r` print relative results with a `.\` prefix instead of `./`.
- bash discovery through `PATH` requires a POSIX emulation marker (`msys-2.0.dll`/`cygwin1.dll`) next to (or one `usr/bin` away from) the candidate, so the WSL launcher `C:\Windows\System32\bash.exe` is skipped; resolution failures list the skipped candidates.

## Compatibility

Version 2.3.1 supports DSH `0.3.0-rc.1` and `0.3.0-rc.2` — all four presets were compared item by item against the official rc.2 package and match exactly; rc.2 only adds the `chat` preset this bundle never touches — plus the later `0.3.x` releases that `^0.3.0-rc.1` accepts, including the 0.3.0 release. The bundle replaces the complete configuration of four built-in presets: a successful shell command alone does not establish compatibility with another host's presets or sandbox. A host upgrade can change the preset list — 0.3.0 adds the `chat` preset, so the `ptc`, `minimal`, and `cordis` orders this bundle mirrors shift down — which is why every DSH version needs a matching plugin version. On the previous host, pin `dsh-coreutils-bash@2.1.0` (DSH `0.2.3-alpha.3`).


For a DSH upgrade, fetch the target host with `npm pack @deepseek-ai/dsh-web-app@<target-version>`, extract it and run `node scripts/parse-patch.mjs --upstream <extracted-package-directory> --version <target-version>` (without `--version` the pinned `0.3.0-rc.1` baseline applies). It compares all non-shell settings in the four presets, including ordering and Loader expressions.

## Development

On Windows, install the development dependencies and run:

```powershell
npm install
npm test
npm run test:runtime
npm run test:pwsh
```

`npm test` checks the preset structure and uses simulated host processes to exercise argv, the environment, sandbox denials, cancellation, background jobs, and persistent terminal startup. The last two commands run the machine's actual Bash/Coreutils and PowerShell; these are not OS sandbox end-to-end tests.
- `scripts/test-resolve.mjs` — self-check for runtime resolution and a real bash run.
- `scripts/probe.mjs` — bash + Coreutils probe under a controlled PATH.
- `scripts/load-installed.mjs` — smoke-loads the executor module from an installed profile.

## License

Released under the [MIT License](LICENSE).
