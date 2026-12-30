# Coreutils Bash for DeepSeek Harness

[简体中文](README.md) | [English](README.en.md)

This bundle adds native Bash backed by Microsoft Coreutils to DeepSeek Harness (DSH) on Windows while retaining official PowerShell capabilities. The standard/ptc/cordis presets expose both one-shot `bash` and `pwsh`; minimal exposes persistent Bash and PowerShell.

## How it works

The bundle hooks into DSH's standard composition through a [cordis.patch.yml](cordis.patch.yml) patch layer:

- It keeps the root `pwsh-sandbox` executor (`@deepseek-ai/dsh-pwsh-sandbox`) for permission-presets. Each of `standard`, `ptc`, and `cordis` mounts two separate `ctx.shell` isolation groups: official `pwsh-sandbox` + `tool-pwsh`, and this package's `coreutils-bash-sandbox` + `tool-bash`. The providers never share a `ctx.shell` scope, so Bash and PowerShell each retain their own sandbox, approval, and tool semantics.
- It rewrites the shell-related rows of `standard`, `ptc`, `cordis`, and `minimal`: the first three expose both one-shot `bash` and official `pwsh`; minimal exposes persistent Bash and official persistent PowerShell inside its isolated `terminals` group (this package's `coreutils-bash` backend from `dsh-coreutils-bash/terminal`, plus the official `dsh-terminal-bash` `pwsh` backend and `dsh-tool-pwsh-persistent`).
- It registers a `coreutils-bash` backend into the persistent terminal group (`optional-persistent-terminals`, from the official terminal bundle); when that group is absent from the composition, the insert is skipped with a warning and everything else keeps working.
- Only Bash child processes (one-shot `bash` and the `coreutils-bash` persistent terminal) get a rewritten environment: caller values with the same names are overridden with `DSH_COREUTILS_BASH=1` and `DSH_COREUTILS_BIN=<absolute Coreutils command directory>`, and the runtime directories are prepended to `PATH` — the GNU find shim directory (when available), the Coreutils command directory, and the directory containing `bash.exe` — followed by the caller's existing `PATH` with duplicates removed. The persistent terminal also sets `NO_COLOR=1`. Native pwsh command resolution is left unchanged.
- By default (`findProvider: 'gnu'`): in some versions uutils `find` expands wildcards inside `-name`/`-path` predicates itself on Windows, which may make `find . -name '*.txt'` fail with an `unknown predicate`-style error. To get GNU findutils semantics, the resolver copies the GNU `find.exe` next to `bash.exe` (same directory or one `usr\bin` above) into a `dsh-coreutils-bash-gnu-find\<hash-key>\` subdirectory under the system temp directory, isolated by source and content (the actual root follows `os.tmpdir()`). That directory goes first on Bash `PATH` and shadows only `find.exe`; every other utility still resolves to Coreutils. Each resolution verifies that the copy still matches the source content and refreshes it through temporary files when it does not; **if reading, verification, or refresh fails, an untrusted old copy is never placed on `PATH`**. Instead the resolver logs one warning and falls back to Coreutils' `find` (Bash keeps working, but GNU semantics are no longer guaranteed). Set `'coreutils'` to skip the shim and use Coreutils' `find` directly.

If only the GNU source's timestamp changes, its verified shim is reused without replacing a running Windows executable. If the source exists but a temporary write or lock conflict prevents shim creation, later calls retry instead of permanently caching the fallback.

The executor extends the official `SandboxBashExecutor` and only replaces Bash's argv and child environment. Sandbox modes, fail-closed behavior (no available runner yields `SANDBOX_UNAVAILABLE`, never an unconfined pass-through), timeout budgets, output limits, cancellation, and process cleanup remain upstream behavior.

## Prerequisites

- Windows (this bundle is only meaningful on Windows).
- Git for Windows or MSYS2, providing `bash.exe`.
- Microsoft Coreutils, installed for example with `winget install Microsoft.Coreutils`.
- When installing through the standard CLI flow without a launcher-provided package manager, `pnpm` must be on `PATH` (or `pnpmCommand` must be configured).
- Developing or running the repository tests requires Node.js 24.22.0 or newer (`package.json` sets `engines.node` to `>=24.22.0`).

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

Without a version, this installs npm's `latest` release. Once 2.7.1 is published, pin it with (this repository migration does not publish to npm automatically):

```bash
dsh plugin add dsh-coreutils-bash@2.7.1
```

Supported install specs:

| Form | Example |
| --- | --- |
| npm (recommended, latest) | `dsh-coreutils-bash` |
| npm (pinned version) | `dsh-coreutils-bash@2.7.1` |
| Local directory (absolute path) | `D:\github\dsh-coreutils-bash` |
| GitHub repository | `github:fqscfqj/dsh-coreutils-bash` |
| Git URL | `git+https://github.com/fqscfqj/dsh-coreutils-bash.git` |

GitHub / Git URL installs follow the repository's default branch and may include changes not yet published to npm.

Installation enables the bundle by default. Installation and selection affect every session in the profile; `plugin_manager` tool operations require `danger-full-access` or per-call approval. If the same package is already present in the profile (for example previously wired in by hand as `link:`), the standard install may report `already-installed`; remove the existing entry first and install again to run the full flow.

Additional notes:

- Local-directory installs usually wire the package in with pnpm `link:`. The linked package directory itself has not installed the peers that the DSH runtime provides, so pnpm may print unmet-peer WARN lines for them. Such warnings are expected noise for a link install only when the peer named in the warning is actually provided by the running DSH host and its version satisfies the range declared in `package.json`. **Do not treat every peer WARN as ignorable**: a version-range mismatch, a peer the host does not provide, an incompatible `engines.dsh` (which blocks install or activation), or a failed install must each be checked and handled. Other install forms such as GitHub / Git URLs do not necessarily emit the same warnings as a linked directory; the actual install output is authoritative.
- Installation affects the whole profile. Follow the `application` status and `nextStep` returned by the install operation. `applied` does not require a restart; for `restart-required`, failures, or other statuses, follow `nextStep`.

### Verify the installation

In any session's Bash tool run:

```bash
printf 'DSH_COREUTILS_BASH=%s\n' "${DSH_COREUTILS_BASH:-<unset>}"
printf 'DSH_COREUTILS_BIN=%s\n' "${DSH_COREUTILS_BIN:-<unset>}"
command -v ls; ls --version
command -v find; find --version
```

Expected results:

- `DSH_COREUTILS_BASH=1`, and `DSH_COREUTILS_BIN` points at the Coreutils command directory.
- `command -v ls` points inside Coreutils' `bin` directory (under Git Bash it usually looks like `/c/.../coreutils/bin/ls`), and `ls --version` prints a version line, for example `ls (uutils coreutils) 0.11.0` on Coreutils 0.11.0 here; the version varies by installation.
- With the default `findProvider: 'gnu'`, a GNU find next to bash, and a shim that validated or refreshed successfully, `command -v find` points at `find` under `dsh-coreutils-bash-gnu-find\<hash-key>` in the system temp directory, and the first line of `find --version` is `find (GNU findutils) …` (measured here: `find (GNU findutils) 4.11.0`).
- If GNU find is absent next to bash, or shim reading, validation, writing, or replacement fails, the resolver logs one warning and falls back to Coreutils' find: `find` then lives in the Coreutils directory, and `find --version` is Coreutils find's own version line (uutils find in Coreutils 0.11.0 here prints `find 0.10.0`; it is not guaranteed to contain `uutils coreutils`). Setting `findProvider: 'coreutils'` also uses Coreutils find.
- If the session has no `bash` tool, do not switch presets just to run the commands above. In an available `pwsh` tool you can check native PowerShell and install locations instead, for example `$PSVersionTable.PSVersion.ToString()`, `Get-Command pwsh.exe | Select-Object Source`, and `Test-Path "$env:ProgramFiles\coreutils\bin\ls.exe"`. `DSH_COREUTILS_BASH` being unset in the `pwsh` tool is normal: the variable is injected only into Bash child processes.

## Configuration

The default resolver checks common Git for Windows, MSYS2, and Microsoft Coreutils locations. Bash candidates include `%ProgramFiles%\Git\usr\bin`, `%ProgramFiles%\Git\bin`, `%LOCALAPPDATA%\Programs\Git\usr\bin`, `%LOCALAPPDATA%\Programs\Git\bin`, `C:\msys64\usr\bin`, `%USERPROFILE%\scoop\apps\git\current\usr\bin`, plus `bash.exe`/`bash` on `PATH` that carry the POSIX emulation marker. Coreutils candidate roots include `%ProgramFiles%\coreutils`, `%LOCALAPPDATA%\Programs\coreutils`, `%USERPROFILE%\scoop\apps\coreutils\current`, and `PATH` entries whose name contains `coreutils`; each root is checked at itself and its `bin` and `cmd` subdirectories. In addition, any `PATH` directory that itself or whose parent contains the distribution marker `coreutils.exe` is a candidate, so custom installs whose directory name lacks `coreutils` are still found while Git's bundled GNU tools are not mistaken for Coreutils. Every candidate must directly contain `ls.exe`, `cat.exe`, `grep.exe`, and `find.exe`, and the resolved `bashPath` and `coreutilsBinPath` are absolute paths. When an installation uses a nonstandard location, override the following fields on the plugin row:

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
| `coreutilsPath` | auto-resolved | Path to `coreutils.exe` or to a Coreutils directory; an explicit value must be an existing file or directory. It locates and records the Coreutils executable; when none is found it may be `null`, without affecting command-directory resolution |
| `coreutilsBinPath` | auto-resolved | Coreutils command directory; must **directly** contain `ls.exe`, `cat.exe`, `grep.exe`, `find.exe`. When set explicitly, only that directory is checked; its `bin` subdirectory is not tried automatically |
| `findProvider` | `gnu` | Only `gnu` or `coreutils` is accepted. `gnu`: shadow Coreutils find with the GNU find next to bash through a hash-verified temporary shim isolated by source and content (for the Windows wildcard problem in some uutils `find` versions); if GNU find is missing or the shim cannot be read, verified, or refreshed, warn and fall back to Coreutils find. `coreutils`: no shim; use Coreutils find directly |

An invalid explicitly configured `bashPath` or `coreutilsBinPath`/`coreutilsPath` fails resolution with diagnostics rather than silently falling back. The executor caches the resolved runtime and checks whether the relevant files or effective configuration changed: replacing an installation, a missing required utility, removal of the resolved `coreutils.exe`, a shim refresh, or a configuration change triggers resolution again without restarting the host; if revalidation fails, resolution throws and never dispatches with a stale cache. See “How it works” for the shim's verification and fallback rules.

### Terminal backend (`dsh-coreutils-bash/terminal`)

Besides the same `bashPath` / `coreutilsPath` / `coreutilsBinPath` / `findProvider` overrides:

| Field | Default | Description |
| --- | --- | --- |
| `backendType` | `coreutils-bash` | Backend name registered with `ctx.terminals`; must be a non-empty string (whitespace-only is rejected) and is stored trimmed |
| `shellDialect` | `bash` | Only `bash` is supported; the config schema accepts only that value and rejects others at load time |
| `shellPath` / `shellArgs` | derived from the runtime | A `shellPath` that is non-empty after trimming takes precedence over `bashPath`; a non-empty string-array `shellArgs` is used as given, otherwise the default is `--noprofile --norc -i` |
| `rows` / `cols` | `40` / `160` | Initial PTY size |
| `scrollbackLines` / `scrollbackMaxBytes` | `10000` / 4 MiB | Scrollback buffer |
| `maxReadBytes` | `262144` | Per-read cap (must not exceed `scrollbackMaxBytes`) |
| `pollIntervalMs` / `exactProbeAfterMs` | `50` / `150` | Readiness polling |
| `idleSilenceMs` / `handoffGraceMs` | `3000` / `500` | Silence and handoff grace (both positive safe integers; `handoffGraceMs` must be at least `pollIntervalMs`) |
| `promptTailGraceMs` | `0` | Prompt-tail tolerance; a non-negative safe integer, and when nonzero must be at least `pollIntervalMs` |
| `timeoutMs` | `30000` | Absolute timeout bound for one send and for startup readiness; set to `300000` in the minimal preset; must not exceed `2147483647` |
| `disposeGraceMs` | `3000` | Disposal grace period |

Validation rules: `rows`, `cols`, `scrollbackLines`, `scrollbackMaxBytes`, `maxReadBytes`, `pollIntervalMs`, `exactProbeAfterMs`, `idleSilenceMs`, `handoffGraceMs`, `timeoutMs`, and `disposeGraceMs` must be positive **safe integers**; `promptTailGraceMs` must be a non-negative safe integer (`0` is allowed). In addition, `maxReadBytes <= scrollbackMaxBytes`, `handoffGraceMs >= pollIntervalMs`, and a nonzero `promptTailGraceMs` must be `>= pollIntervalMs`; `timeoutMs`, `pollIntervalMs`, and `disposeGraceMs` must not exceed `2147483647`; `backendType` must be non-empty after trimming; `shellDialect` accepts only `bash`, and `findProvider` accepts only `gnu`/`coreutils`.

## Behavior

- `standard`, `ptc`, and `cordis` expose both one-shot `bash` and `pwsh`; each call starts a fresh process, so `cd`, variables, functions, and modules do not persist across calls.
- `minimal` exposes persistent `bash` and `pwsh`: each agent gets its own long-lived shell per dialect, with commands executed serially. Bash `cd`, exported variables, and functions, as well as PowerShell variables, functions, and imported modules, persist independently in each shell; the two shells do not share a current directory or process-local state. `exit`, a timeout, cancellation, or a reset closes the affected shell, and the next command starts from a clean state.
- `chat` stays exactly as the host ships it: it has no shell tools, and this bundle only rewrites the shell rows of the other three presets.
- On Windows the official persistent terminal panel prefers `pwsh`, then `powershell`. This bundle registers a separate backend named `coreutils-bash`; it does not change the panel's preferred shell.

### Native file display and preview

This bundle adds no preview UI and does not change DSH's file-tool configuration:

- `standard`, `ptc`, and `cordis` retain the official `read`, `read_image`, `glob`, `grep`, and other file tools and their native views. Text reads carry line numbers, paging data, and an optional language hint. Clicking a native file card's path opens DSH's existing sidebar preview; it does not open automatically or send the sidebar content back to the model.
- `minimal` keeps the official `read: false`, `readImage: true`, `write: false`, and `edit: false`, with no additional `glob`/`grep`. Image reads still depend on the attachment service, supported formats, and model image capabilities. `chat` also stays as shipped.
- Shell `cat`, `grep`, and similar commands remain terminal output, not file cards. Official `read` accepts UTF-8 text; `read_image` accepts PNG/JPEG/WebP/GIF. A format supported by the UI preview is not necessarily readable by the model through these tools.
- Relative file-tool paths resolve from the session directory, not a persistent Bash `cd`; use session-relative or native absolute paths across shells. `present` is the native deliverable tool, not a reading tool.

## Preserving PowerShell capabilities

Use native PowerShell syntax directly in the `pwsh` tool, without a Bash parsing layer. Object creation, filtering, and property access remain in one PowerShell pipeline:

```powershell
1, 2, 3 | ForEach-Object { [pscustomobject]@{ Value = $_; Double = $_ * 2 } } |
  Where-Object Double -gt 2 | Select-Object Value, Double | ConvertTo-Json -Compress
```

Cmdlets, modules, Windows paths, `$env:NAME`, the registry provider, and object pipelines within PowerShell remain native PowerShell features. This bundle does not translate them to Bash or reimplement the PowerShell executor.

The native DSH boundaries still apply:

- One-shot `pwsh` uses `-NoProfile` and does not load the user profile automatically; explicitly `Import-Module` what you need. Use minimal's persistent `pwsh` or the official PowerShell terminal for cross-call state.
- Read-only ConstrainedLanguage restricts non-core .NET types, static calls, `Add-Type`, COM, and reflection (possibly reporting "only core types"); workspace-write and host policy may also restrict operations. Under both restricted modes programs generally cannot open named pipes, so capturing another native program's output through piped stdio may fail with `EPERM`. Keeping pwsh does not bypass the sandbox or grant administrator privileges.
- Bash/PowerShell process boundaries carry bytes/text rather than live objects; explicitly use `ConvertTo-Json` and `ConvertFrom-Json` for structured interchange.
- Older or Bash-only sessions can still explicitly launch a child: `pwsh.exe -NoLogo -NoProfile -NonInteractive -Command '$items = 1, 2, 3; $items | ForEach-Object { $_ * 2 }'` (requires `pwsh.exe` on `PATH`). Outer single quotes prevent Bash from expanding `$`; use `-File` with Windows paths, or a UTF-16LE Base64 `-EncodedCommand`, for complex scripts. A child does not retain pwsh state and remains subject to its parent's sandbox. Do not switch shells to retry a denied operation.

Use Bash for regular commands and Coreutils, and `pwsh` for native Windows operations or PowerShell object processing. No provider dialect switching or disabling this bundle is needed. If the session provides only one of the two tools, work with what is actually available and state plainly which part could not be verified.

## Providing AGENTS.md in a project (example)

Save this short example as `AGENTS.md` in your project's root to prefer Bash and use pwsh only when needed. `standard`, `ptc`, and `cordis` load project instructions automatically; `minimal` does not, so put them in the task prompt or configure an instruction plugin separately. This repository provides only the example, not a root `AGENTS.md`.

```markdown
# AGENTS.md

- Prefer dedicated tools for reading, searching, and editing files.
- When a shell is needed, default to `bash` for Git, builds, tests, and routine commands; do not wrap them in PowerShell.
- Use `pwsh` only for PowerShell cmdlets, object pipelines, or native Windows administration.
- Use Git Bash paths such as `/d/path`; quote paths with spaces and literal wildcard patterns.
- One-shot calls retain no state; persistent shells do not share state. Use only available tools.
- Do not switch shells to bypass permission or sandbox denials; follow tool instructions and report them.
- Run relevant tests after changes; briefly report results and unverified items.
```

## Troubleshooting

When resolution fails, the executor throws a diagnostic describing the state of each component: a component already found is reported as `Found Bash: <path>` or `Found Coreutils command directory: <path>`; a missing component with an explicit path reports that configured value as missing, unreadable, or incomplete, and without an explicit path it lists the candidate paths/directories actually checked; skipped non-POSIX bash candidates (such as WSL) are listed separately; finally it gives installation guidance and the configurable fields. The diagnostic language is Chinese or English depending on whether `LC_ALL`/`LC_MESSAGES`/`LANG` starts with `zh`. Resolution only checks that candidates exist and are readable; it does not guarantee that they can execute or work together. When you see a failure:

1. Confirm `bash.exe` runs directly from Git Bash/MSYS2.
2. Confirm the Coreutils command directory itself directly contains `ls.exe`, `cat.exe`, `grep.exe`, and `find.exe`.
3. Set `bashPath`, `coreutilsPath`, or `coreutilsBinPath` explicitly on the plugin row and make sure the explicit path exists. `coreutilsBinPath` must name the directory that directly holds those executables; `coreutilsPath` may name `coreutils.exe` or its installation directory.

The repository ships these self-check scripts (Node.js 24.22.0 or newer required; install development dependencies with `npm ci` or `npm install` first):

```bash
node scripts/test-resolve.mjs   # same as npm run test:runtime: verify runtime resolution and a real bash run
node scripts/probe.mjs          # resolve the local runtime and probe bash + Coreutils inside its environment; prints JSON
```

`probe.mjs` accepts the environment variables `DSH_BASH_PATH` and `DSH_COREUTILS_BIN` to override the Bash and Coreutils command directory being probed. It prints the resolved runtime, the child output, and its exit status, and exits with the probed command's status.

## Windows notes

Bash commands use Bash syntax and Git Bash/MSYS2 path conventions. Microsoft Coreutils follows Windows ACL and process semantics, so POSIX signals, `/dev/null`, Unix permissions, and every GNU utility should not be assumed to behave exactly as on Linux.

Additional things to keep in mind:

- In some versions or invocation styles, uutils `find` expands wildcards inside predicates such as `-name`/`-path` itself according to Windows conventions, which can make `find . -name '*.txt'` fail with an `unknown predicate`-style error. It does not reproduce on every version: on Microsoft Coreutils 0.11.0 here (uutils find 0.10.0), run from PowerShell and from Git Bash configured like this bundle's runtime, `find . -name '*.txt'` returned `.\sub\target.txt` with exit code 0, and `-iname '*.TXT'` worked too. The default `findProvider: 'gnu'` still shadows find with the GNU find shim for consistent GNU findutils semantics; to use Coreutils find directly, set `findProvider: 'coreutils'` and verify the predicates you need against your version. See above for the fallback when no usable GNU find exists.
- Do not hardcode relative-path prefixes: on the same machine, GNU find (through the shim) running `find . -name '*.txt'` printed `./sub/target.txt`, while Coreutils `find .` and `grep -r x .` printed `.\sub\target.txt` and `.\sub\other.log:x`. Prefixes vary with the tool, version, and path arguments, so scripts should normalize path separators explicitly instead of matching a fixed `./` or `.\` prefix.
- Bash discovered through `PATH` must carry a POSIX emulation marker (`msys-2.0.dll`/`cygwin1.dll` in the candidate's own directory or in its parent's `usr\bin`), so the WSL launcher `C:\Windows\System32\bash.exe` is skipped during PATH discovery; an explicit `bashPath` and the built-in standard-location candidates are not filtered by that marker check. When resolution fails and candidates were skipped, the diagnostic lists them separately.

## Bash availability in the system prompt

When this bundle is enabled, each preset mounts `dsh-coreutils-bash/prompt` (the `coreutils-bash-guidance` row) next to the `bash` tool. It registers a system-prompt section through `ctx.systemPrompt.section()` (name `coreutils-bash:availability`, placed directly after the official `TOOL_BASH` section) that tells the model a native Coreutils Bash executor is mounted, that the `bash` tool is callable, that it is neither WSL nor a translation layer, and when to prefer `bash` versus `pwsh`. An `AGENTS.md` hint is no longer needed to advertise bash.

- The claim is self-validating: it renders only while this bundle's executor (the one exposing the `runtime()` seam) is mounted in that scope and its runtime resolves Bash plus a complete Coreutils directory. When resolution fails, when the mounted provider is the official `bash-local`, or when the preset declares no such capability, the section renders empty and withdraws instead of advertising a tool that cannot run.
- `standard` / `ptc` claim the one-shot `bash` tool; `minimal` claims only the persistent Bash terminal backend (`coreutils-bash` present in `terminals.listBackends()`).
- Configurable through `text` (custom copy), `order` (custom placement), `oneShot` / `persistent` (declared capabilities) and `backendType`.
- Disabling or removing the plugin retires the section with its `retirement` notice.

## Compatibility

Version 2.7.1 declares range compatibility with the DSH **0.4.1 series**: `engines.dsh` and all six DSH peers (now including `@deepseek-ai/dsh-system-prompt`) use **`^0.4.1-alpha.1`**, with Cordis / Schemastery peers at `~4.3.1-alpha.1` / `~3.21.1-alpha.1`. This accepts prereleases from `0.4.1-alpha.1`, stable `0.4.1`, and later `0.4.x` patches, excluding `0.4.0`, `0.3.x` and `0.5.x`. **The runtime-tested baseline is `0.4.1-alpha.1` (the installed desktop build); a range is not a testing guarantee for future releases.** Development dependencies and the lockfile pin that baseline; local `node_modules` only moves to 0.4.1 after `npm install`. 2.7.1 fixes the default export in `prompt.js`: the Loader's `unwrapExports()` prefers `default`, and a bare function drops `inject`/`Config`, which made new sessions fail with `cannot get property "systemPrompt" without inject`; the module now uses named exports only.

Evidence and limits:

- The patch mirrors the three official `@deepseek-ai/dsh-web-app@0.4.1-alpha.1` presets (standard / ptc / minimal), replacing only shell rows. Pinned digests and official fixtures protect every non-shell setting against losing new tools or instructions through a full configuration override. `chat` is not overridden; 0.4.1 removed the built-in `cordis` preset, so this bundle no longer overrides `preset-cordis` (the Loader warns about and skips overrides of a removed row).
- It follows the 0.4.1 layout: `ptc` is the default agent mode (order 1), `standard` is the legacy mode (order 3, `availability: legacy`), and `minimal` is `availability: hidden`. Both agent presets carry the explicit `tool-cua` row (`exposedTool: cua_run_code` for standard, `cua` for ptc), and `ptc` keeps `tool-registry-ptc`, `tool-cordis` and the conditionally enabled `tool-plugin-market`.
- The executor continues delegating sandbox and lifecycle handling to official `SandboxBashExecutor`; the terminal uses official `BashTerminalBackend`'s PTY factory. Mock tests cover environment injection, fail-closed behavior, cancellation, background work, and terminal startup seams.
- `npm run test:matrix` installs isolated, same-version `0.4.1-alpha.1` dependencies. Separate scripts exercise actual local Bash/Coreutils, PowerShell, and native file-result protocols. Mock tests create no live PTY and are not Windows ACL sandbox end-to-end acceptance; protocol tests do not establish GUI or profile-installation verification.
- Installation no longer refuses a host just because it advances within the range. Since the patch replaces complete official preset configurations, changed interfaces or non-shell settings may still require migration. Run structural and execution-chain checks after upgrades. The checker is a development diagnostic, not an automatically executed installation gate.

- DSH in the `^0.4.1-alpha.1` range (including `0.4.1-alpha.1`): use this repository's 2.7.1, or that npm version after publication.
- DSH `0.4.0-alpha.1`–`0.4.0`: stay on `dsh-coreutils-bash@2.6.0`; the 2.7.1 preset patch is written for the 0.4.1 layout and is not intended for 0.4.0 hosts.
- DSH `0.3.0-rc.1`–`0.3.0-rc.5`: pin `dsh-coreutils-bash@2.5.0`.
- Still on DSH `0.2.3-alpha.3`: pin `dsh-coreutils-bash@2.1.0`.

To audit a new host, fetch it with `npm pack @deepseek-ai/dsh-web-app@<target-version>`, extract it, and run `node scripts/parse-patch.mjs --upstream <extracted-package-directory>`. The manifest version is detected; an explicit `--version` must match it. In-range releases pass when their actual structure matches the baseline, without an exact allowlist; shell-contract or non-shell drift still fails. Without `--upstream`, only the pinned `0.4.1-alpha.1` baseline is checked: `--version` cannot relabel that fixture as a future release. Structural checks do not validate execution interfaces; also review upgrade guides and run execution-chain tests.

## Development

On Windows, install the development dependencies and run. Node.js 24.22.0 or newer is required (`engines.node` is `>=24.22.0`; verified here on Node 24.22.0). The repository ships `package-lock.json`, so prefer `npm ci` to install from the lockfile; `npm install` also works for an initial setup or when updating dependencies:

```powershell
npm ci
npm test
npm run test:runtime
npm run test:pwsh
npm run test:matrix   # optional: install isolated 0.4.1-alpha.1 dependencies online and test executor/terminal seams
npm run test:native   # optional: verify the installed DSH's native file-result protocol
```

`npm test` runs `scripts/test-unit.mjs`, `scripts/test-executor.mjs`, `scripts/test-prompt.mjs`, `scripts/test-patch.mjs`, `scripts/test-compatibility.mjs`, and `scripts/parse-patch.mjs`: it checks presets, uses simulated host processes to exercise argv, environment, sandbox denials, cancellation, background jobs, and persistent terminal startup, and verifies finite version ranges and embedded official fixtures. `npm run test:runtime` and `npm run test:pwsh` run actual Bash/Coreutils and PowerShell; they are not OS sandbox end-to-end tests, and `test:pwsh` skips with exit code 0 when no `pwsh.exe` is found.

- `scripts/test-unit.mjs` — unit checks for `PATH` casing and environment rewriting (overriding caller markers without mutating the input object), GNU find shim content validation/isolated cache/refresh/staging cleanup, renamed PATH directories and `coreutils.exe` distribution-marker discovery, quoted and relative configuration normalization, fail-closed handling of invalid paths and providers, and terminal default arguments.
- `scripts/test-executor.mjs` — simulated-host tests for full-access/restricted argv and policy, rejection of direct-argv bypass, fail-closed behavior, runner-failure precedence, cancellation, background read/kill, and the persistent terminal startup path (no live PTY is created). It also covers `program` reporting the configured bash, runtime-cache revalidation after a required utility is removed or configuration changes, defaults for partial raw terminal configuration, and terminal enum, `backendType`, and read-bound validation.
- `scripts/parse-patch.mjs` — checks shell rows and complete non-shell settings against the pinned baseline or an in-range `--upstream` package; rejects out-of-range versions and structural drift.
- `scripts/test-patch.mjs` — tests matching in-range structures, out-of-range rejection, drift, isolation, backend pairing, and invalid arguments. Relabelled fixture manifests test range handling, not actual future releases.
- `scripts/test-compatibility.mjs` — verifies the 0.4.1 engine/peer ranges, prerelease rules, exclusion of 0.3/0.5, and framework ranges; run by `npm test`.
- `scripts/test-matrix.mjs` — (`npm run test:matrix`) installs isolated dependencies for the audited host, checks that DSH versions are not mixed, then runs executor/terminal mock tests; it does not modify workspace dependencies or create a live PTY.
- File-tool checks reject changed switches, replaced/duplicated/removed official tools, and upstream drift. `npm run test:native` verifies file-result protocols using the current DSH's official modules, still pinned to the tested `0.4.1-alpha.1` baseline. It is not an installation gate, UI screenshot, or installed-plugin acceptance test. A new host needs a protocol audit and updated test baseline; version mismatches fail explicitly.
- `scripts/test-resolve.mjs` — (`npm run test:runtime`) resolves the local runtime and really executes Bash/Coreutils, GNU find, and the WSL guard; it also uses `cygpath -w` to confirm that `command -v ls` really lands in the resolved Coreutils directory.
- `scripts/test-pwsh.mjs` — (`npm run test:pwsh`) native PowerShell smoke test; skipped when no usable `pwsh.exe` exists.
- `scripts/probe.mjs` — probes Bash, Coreutils, GNU find, and other commands inside the resolved runtime environment and prints JSON; supports `DSH_BASH_PATH` and `DSH_COREUTILS_BIN`.
- `scripts/load-installed.mjs` — resolves and imports `dsh-coreutils-bash/executor`, `dsh-coreutils-bash/terminal` and `dsh-coreutils-bash/prompt` from an installed profile for an export smoke check; usage `node scripts/load-installed.mjs <profile-directory>`, or set `DSH_PROFILE_DIR` first.

## License

Released under the [MIT License](LICENSE).
