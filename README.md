# Coreutils Bash for DeepSeek Harness

[简体中文](README.md) | [English](README.en.md)

这个 Bundle 将 DeepSeek Harness（DSH）在 Windows 上的 Bash 工具切换为由 Microsoft Coreutils 支持的原生 Bash，同时保留官方 PowerShell 能力。标准/ptc/cordis 预设同时提供一次性 `bash` 与 `pwsh`；minimal 预设同时提供持久 Bash 与持久 PowerShell。

## 工作原理

Bundle 通过一份 [cordis.patch.yml](cordis.patch.yml) 补丁层接入 DSH 的标准组合流程：

- 保留根组合中的 `pwsh-sandbox` 执行器（`@deepseek-ai/dsh-pwsh-sandbox`），供 permission-presets 使用；`standard`、`ptc`、`cordis` 预设各自建立两个互不共享 `ctx.shell` 的隔离组：官方 `pwsh-sandbox` + `tool-pwsh`，以及本包的 `coreutils-bash-sandbox` + `tool-bash`。这样 Bash 和 PowerShell 各自保留完整的沙箱、审批与工具语义，不会因为两个 provider 注册在同一作用域而冲突。
- 重写 `standard`、`ptc`、`cordis`、`minimal` 四个内置预设的 Shell 相关行：前三者同时启用一次性 `bash` 与官方 `pwsh`；minimal 在独立的 `terminals` 隔离域内同时提供持久 Bash 与官方持久 PowerShell（`dsh-coreutils-bash/terminal` 的 `coreutils-bash` 后端，以及官方 `dsh-terminal-bash` 的 `pwsh` 后端与 `dsh-tool-pwsh-persistent`）。
- 向持久终端组（`optional-persistent-terminals`，来自官方终端 Bundle）注册 `coreutils-bash` 后端；当前组合没有该组时此插入被跳过并给出警告，不影响其余功能。
- 只有 Bash 子进程（一次性 `bash` 与 `coreutils-bash` 持久终端）的环境会被改写：覆盖调用方环境中的同名变量，设置 `DSH_COREUTILS_BASH=1`、`DSH_COREUTILS_BIN=<Coreutils 命令目录的绝对路径>`，并把运行时路径前置到 `PATH`——GNU find shim 目录（若可用）、Coreutils 命令目录、`bash.exe` 所在目录，之后是调用方原有 `PATH`（去除重复项）。持久终端还设置 `NO_COLOR=1`。原生 pwsh 的命令解析环境不受影响。
- 默认 `findProvider: 'gnu'`：部分版本的 uutils `find` 在 Windows 上会提前展开 `-name`/`-path` 等谓词中的通配符，可能使 `find . -name '*.txt'` 报 `unknown predicate` 一类错误。为获得与 GNU findutils 一致的语义，解析器会把 `bash.exe` 旁的 GNU `find.exe`（同目录或其上一级的 `usr\bin`）复制到系统临时目录下按来源与内容隔离的 `dsh-coreutils-bash-gnu-find\<哈希键>\` 子目录（实际根目录以 `os.tmpdir()` 为准），并把该目录放到 Bash `PATH` 最前，仅遮蔽 `find.exe` 一个命令，其余工具仍由 Coreutils 提供。每次解析都会校验副本是否与来源内容一致，失效时先写临时副本再替换；**无法读取、校验或刷新时不会把不可信的旧副本放上 `PATH`**，而是记录一次警告并回退到 Coreutils 的 `find`（Bash 仍可用，但 GNU 语义不再保证）。设为 `'coreutils'` 则不创建 shim，直接使用 Coreutils 的 `find`。

GNU 来源只更新时间但内容未变时，继续复用已验证的 shim，避免替换正在运行的 Windows 程序。来源存在但 shim 因临时写入或锁冲突而创建失败时，后续调用会重试，而不是永久缓存回退状态。

执行器继承官方 `SandboxBashExecutor`，本包只替换 Bash 命令的 argv 与子进程环境；沙箱模式、失败关闭（无可用 runner 时以 `SANDBOX_UNAVAILABLE` 失败而不无隔离直通）、超时预算、输出限制、取消与进程清理沿用上游实现。

## 前置要求

- Windows（本 Bundle 只在 Windows 上有意义）。
- Git for Windows 或 MSYS2，提供 `bash.exe`。
- Microsoft Coreutils，可通过 `winget install Microsoft.Coreutils` 安装。
- 若通过 CLI 标准流程安装且启动器未内置包管理器，则需要 `pnpm` 在 `PATH` 中（或配置 `pnpmCommand`）。
- 参与开发或运行仓库测试需要 Node.js 24.22.0 或更高（`package.json` 的 `engines.node` 为 `>=24.22.0`）。

Microsoft Coreutils 提供的是 `ls`、`cat`、`grep`、`find` 等原生 Windows 工具（基于 uutils），它并不是 Bash 解释器。因此本 Bundle 需要同时安装上述两个组件，并且绝不会静默回退到 PowerShell。

## 安装

本 Bundle 是标准的 DSH 第三方 Bundle（`package.json` 声明 `dsh.bundle.patch`），可通过 DSH 标准安装流程安装：

以下方式走同一条标准安装流程，效果一致：

- **桌面版 / Web 界面**：侧栏「插件」页 → 安装，填入安装 spec，一键完成。
- **Agent 工具**：让 Agent 调用 `plugin_manager` 的 `install_bundle`。
- **CLI**：`dsh plugin add <spec>`（指定 profile 用 `dsh plugin --profile <name> add <spec>`）。

推荐从 [npm](https://www.npmjs.com/package/dsh-coreutils-bash) 安装：在插件安装页填写 `dsh-coreutils-bash`，或执行：

```bash
dsh plugin add dsh-coreutils-bash
```

不指定版本时安装 npm 的 `latest` 版本；2.7.1 发布后，需要固定该版本时使用（本次仓库适配不自动发布 npm）：

```bash
dsh plugin add dsh-coreutils-bash@2.7.1
```

支持的安装 spec：

| 形式 | 示例 |
| --- | --- |
| npm（推荐，latest） | `dsh-coreutils-bash` |
| npm（固定版本） | `dsh-coreutils-bash@2.7.1` |
| 本地目录（绝对路径） | `D:\github\dsh-coreutils-bash` |
| GitHub 仓库 | `github:fqscfqj/dsh-coreutils-bash` |
| Git URL | `git+https://github.com/fqscfqj/dsh-coreutils-bash.git` |

GitHub / Git URL 安装跟随仓库默认分支，可能包含尚未发布到 npm 的改动。

安装即默认启用。安装与启用会作用于该 profile 下的所有会话；`plugin_manager` 工具操作需要 `danger-full-access` 权限或当次审批。若同一包已存在于 profile（例如此前以 `link:` 方式手工接入），标准安装可能报告 `already-installed`，先移除现有条目再安装即可走完整流程。

补充说明：

- 从本地目录安装通常以 pnpm `link:` 方式接入。被链接的包目录本身没有安装 DSH 运行时提供的 peer，pnpm 可能为它们输出 unmet peer WARN；只有当警告指向的 peer 确实由当前 DSH 宿主提供、且版本满足 `package.json` 声明的范围时，这类链接安装的警告才属于预期噪音。**不要把所有 peer WARN 一概当作可以忽略**：版本范围不匹配、并非由宿主提供的 peer、`engines.dsh` 不兼容（会阻止安装或激活）或安装失败都应逐条核实并处理。GitHub / Git URL 等其他安装形式不一定出现链接目录的同类警告，但同样以实际安装输出为准。
- 安装作用于整个 profile；以安装操作返回的 `application` 和 `nextStep` 为准。显示 `applied` 时不需要重启；出现 `restart-required`、失败或其他状态时按 `nextStep` 处理。

### 验证安装

在任意会话的 Bash 工具中执行：

```bash
printf 'DSH_COREUTILS_BASH=%s\n' "${DSH_COREUTILS_BASH:-<unset>}"
printf 'DSH_COREUTILS_BIN=%s\n' "${DSH_COREUTILS_BIN:-<unset>}"
command -v ls; ls --version
command -v find; find --version
```

预期结果：

- `DSH_COREUTILS_BASH=1`，`DSH_COREUTILS_BIN` 指向 Coreutils 命令目录。
- `command -v ls` 指向 Coreutils 的 `bin` 目录（Git Bash 下通常形如 `/c/.../coreutils/bin/ls`），`ls --version` 输出版本行，例如本机 Coreutils 0.11.0 上为 `ls (uutils coreutils) 0.11.0`；版本号随安装版本变化。
- 在默认 `findProvider: 'gnu'` 且 bash 旁存在 GNU find、shim 校验或刷新成功时，`command -v find` 指向系统临时目录下 `dsh-coreutils-bash-gnu-find\<哈希键>\find`（实际显示为 Git Bash 风格路径），`find --version` 首行为 `find (GNU findutils) …`（本机实测 `find (GNU findutils) 4.11.0`）。
- 若 bash 旁没有 GNU find，或 shim 的读取、校验、写入、替换失败，解析器记录一次警告并回退到 Coreutils 的 find：此时 `find` 位于 Coreutils 目录，`find --version` 是 Coreutils find 自己的版本行（本机 Coreutils 0.11.0 的 uutils find 输出 `find 0.10.0`，不保证含 `uutils coreutils` 字样）。设置 `findProvider: 'coreutils'` 时同样使用 Coreutils find。
- 若当前会话没有 `bash` 工具，不要为了执行上面的命令而切换预设。可在可用的 `pwsh` 工具中核对原生 PowerShell 与安装位置，例如 `$PSVersionTable.PSVersion.ToString()`、`Get-Command pwsh.exe | Select-Object Source`、`Test-Path "$env:ProgramFiles\coreutils\bin\ls.exe"`。`pwsh` 工具里 `DSH_COREUTILS_BASH` 为空是正常的：该变量只注入 Bash 子进程。

## 配置

默认解析器会检查常见的 Git for Windows、MSYS2 和 Microsoft Coreutils 安装位置。Bash 候选包括 `%ProgramFiles%\Git\usr\bin`、`%ProgramFiles%\Git\bin`、`%LOCALAPPDATA%\Programs\Git\usr\bin`、`%LOCALAPPDATA%\Programs\Git\bin`、`C:\msys64\usr\bin`、`%USERPROFILE%\scoop\apps\git\current\usr\bin`，以及 `PATH` 中带 POSIX 仿真标记的 `bash.exe`/`bash`。Coreutils 候选根包括 `%ProgramFiles%\coreutils`、`%LOCALAPPDATA%\Programs\coreutils`、`%USERPROFILE%\scoop\apps\coreutils\current`，以及 `PATH` 中路径名含 `coreutils` 的目录；每个根会检查自身及其 `bin`、`cmd` 子目录。此外，`PATH` 中任意自身或其父目录存在发行标记 `coreutils.exe` 的目录也会作为候选，因此安装目录名不含 `coreutils` 也不会漏检，同时不会把 Git 自带的 GNU 工具误认为 Coreutils。所有候选都要求被选中的目录内直接存在 `ls.exe`、`cat.exe`、`grep.exe`、`find.exe`。解析得到的 `bashPath`、`coreutilsBinPath` 为绝对路径。如果安装位置非标准，可以在插件行中覆盖以下字段：

### 执行器（`dsh-coreutils-bash/executor`）

| 字段 | 默认 | 说明 |
| --- | --- | --- |
| `cwd` | `process.cwd()` | 命令工作目录 |
| `timeoutMs` | `120000` | 单次命令超时 |
| `maxTimeoutMs` | `600000` | 超时上限 |
| `maxOutputBytes` | `64000` | 输出截断阈值 |
| `maxSpillBytes` | `67108864` | 溢出文件上限 |
| `graceMs` | `3000` | 终止宽限期 |
| `bashPath` | 自动解析 | `bash.exe` 完整路径 |
| `coreutilsPath` | 自动解析 | `coreutils.exe` 路径或 Coreutils 目录；显式值必须是存在的文件或目录。用于定位并记录 Coreutils 可执行文件；找不到时可为 `null`，不影响命令目录解析 |
| `coreutilsBinPath` | 自动解析 | Coreutils 命令目录，必须**直接**包含 `ls.exe`、`cat.exe`、`grep.exe`、`find.exe`；显式设置时只检查该目录，不会自动改查其 `bin` 子目录 |
| `findProvider` | `gnu` | 仅接受 `gnu` 或 `coreutils`。`gnu`：用 bash 旁的 GNU find 经按来源与内容隔离、校验哈希的临时 shim 遮蔽 Coreutils find（应对部分版本 uutils `find` 的 Windows 通配符问题）；没有 GNU find 或 shim 无法读取/校验/刷新时告警并回退到 Coreutils find。`coreutils`：不创建 shim，直接使用 Coreutils find |

显式配置的 `bashPath` 或 `coreutilsBinPath`/`coreutilsPath` 无效时，解析会失败并给出诊断，而不是静默回退。执行器会缓存解析结果并校验相关文件与生效配置是否变化：替换安装、必需工具缺失、已解析的 `coreutils.exe` 被删除、shim 刷新或配置变化都会触发重新解析，无需重启宿主；重新校验失败时报错，不会用过期缓存继续派发命令。GNU find shim 的校验与回退规则见“工作原理”。

### 终端后端（`dsh-coreutils-bash/terminal`）

除同样的 `bashPath` / `coreutilsPath` / `coreutilsBinPath` / `findProvider` 覆盖外，还支持：

| 字段 | 默认 | 说明 |
| --- | --- | --- |
| `backendType` | `coreutils-bash` | 注册到 `ctx.terminals` 的后端名；必须是非空字符串（仅空白也报错），保存时去除首尾空白 |
| `shellDialect` | `bash` | 仅支持 `bash`；配置 schema 只接受该值，其他值在加载配置时被拒绝 |
| `shellPath` / `shellArgs` | 由 runtime 推导 | `shellPath` 去除首尾空白后非空时优先于 `bashPath`；`shellArgs` 为非空字符串数组时使用它，否则默认 `--noprofile --norc -i` |
| `rows` / `cols` | `40` / `160` | PTY 初始尺寸 |
| `scrollbackLines` / `scrollbackMaxBytes` | `10000` / 4 MiB | 回滚缓冲 |
| `maxReadBytes` | `262144` | 单次读取上限（不得大于 `scrollbackMaxBytes`） |
| `pollIntervalMs` / `exactProbeAfterMs` | `50` / `150` | 就绪轮询 |
| `idleSilenceMs` / `handoffGraceMs` | `3000` / `500` | 静默与交接宽限（均为正安全整数；`handoffGraceMs` 不得小于 `pollIntervalMs`） |
| `promptTailGraceMs` | `0` | 提示符尾随容忍；为非负安全整数，非零时不得小于 `pollIntervalMs` |
| `timeoutMs` | `30000` | 单次发送与启动就绪的绝对超时上限；minimal 预设中设为 `300000`；不得超过 `2147483647` |
| `disposeGraceMs` | `3000` | 关闭宽限 |

校验规则：`rows`、`cols`、`scrollbackLines`、`scrollbackMaxBytes`、`maxReadBytes`、`pollIntervalMs`、`exactProbeAfterMs`、`idleSilenceMs`、`handoffGraceMs`、`timeoutMs`、`disposeGraceMs` 必须为正**安全整数**；`promptTailGraceMs` 必须为非负安全整数（可为 `0`）。此外 `maxReadBytes <= scrollbackMaxBytes`、`handoffGraceMs >= pollIntervalMs`、`promptTailGraceMs` 非零时必须 `>= pollIntervalMs`；`timeoutMs`、`pollIntervalMs`、`disposeGraceMs` 不得超过 `2147483647`；`backendType` 去除空白后不得为空；`shellDialect` 仅接受 `bash`，`findProvider` 仅接受 `gnu`/`coreutils`。

## 预设行为

- `standard`、`ptc` 和 `cordis` 同时提供一次性 `bash` 与 `pwsh`，每次调用都是全新进程；`cd`、变量、函数、模块不会跨调用保留。
- `minimal` 同时提供持久 `bash` 与 `pwsh`：每个 Agent 各自拥有独立的长期 shell，命令串行执行；Bash 的 `cd`、导出的变量、函数以及 PowerShell 的变量、函数、已导入模块各自保留，但两者不共享当前目录或进程内状态。`exit`、超时、取消或重置会关闭对应 shell，下一条命令从全新状态开始。
- `chat` 保持宿主内置版本不变：它不包含 Shell 工具，本包只改写其余四个预设的 Shell 行，不新增也不删除预设。
- 官方持久终端面板在 Windows 上优先选择 `pwsh`、其次 `powershell`。本包另行注册类型为 `coreutils-bash` 的后端，不更改面板的首选 Shell。

### 原生文件显示与预览

本包不新增预览界面，也不改变 DSH 的文件工具配置：

- `standard`、`ptc`、`cordis` 保留官方 `read`、`read_image`、`glob`、`grep` 等工具及其原生视图。文本读取带行号、分页信息和可选的语言标识；点击原生文件卡的路径，可交给 DSH 已有右侧栏预览。预览不是自动打开，也不会把右侧栏内容回传给模型。
- `minimal` 原样保留官方 `read: false`、`readImage: true`、`write: false`、`edit: false`，不增加 `glob`/`grep`；图片读取仍取决于附件服务、支持格式和模型图像能力。`chat` 同样保持上游配置。
- Shell 中的 `cat`、`grep` 等仍是终端输出，不会变成文件卡。官方 `read` 只读取 UTF-8 文本；`read_image` 支持 PNG/JPEG/WebP/GIF。界面能预览某种格式，不等于模型能通过这些工具读取它。
- 文件工具相对路径按会话工作目录解析，不跟随持久 Bash 内的 `cd`；跨 Shell 使用时应传会话相对路径或原生绝对路径。`present` 是原生交付物工具，不是读取工具。

## 保留 PowerShell 能力

在 `pwsh` 工具中直接使用 PowerShell 语法，不经过 Bash 解析。例如，对象从创建、筛选到取属性都留在同一个 PowerShell 管道中：

```powershell
1, 2, 3 | ForEach-Object { [pscustomobject]@{ Value = $_; Double = $_ * 2 } } |
  Where-Object Double -gt 2 | Select-Object Value, Double | ConvertTo-Json -Compress
```

cmdlet、模块、Windows 路径、`$env:NAME`、注册表 provider 和 PowerShell 内的对象管道仍由原生 PowerShell 提供。本插件不把这些能力翻译成 Bash，也不重新实现 PowerShell 执行器。

边界与原生 DSH 一致：

- 一次性 `pwsh` 使用 `-NoProfile`，不会自动加载用户 profile；需要的模块应在命令中显式 `Import-Module`。跨调用状态使用 minimal 的持久 `pwsh` 或官方 PowerShell 持久终端。
- `read-only` 的 ConstrainedLanguage 限制 .NET 非核心类型、静态调用、`Add-Type`、COM、反射等能力（可能报 "only core types"）；workspace-write 或主机策略也可能限制操作。两种受限模式下程序通常都无法打开命名管道，因此通过管道 stdio 捕获其他原生程序输出时可能报 `EPERM`。保留 pwsh 不会绕过沙箱或获得管理员权限。
- 跨 Bash/PowerShell 进程传递的是字节/文本，不是活对象；需要结构化结果时显式 `ConvertTo-Json`，回到 PowerShell 后再 `ConvertFrom-Json`。
- 旧版或仅有 Bash 的会话仍可显式启动子进程：`pwsh.exe -NoLogo -NoProfile -NonInteractive -Command '$items = 1, 2, 3; $items | ForEach-Object { $_ * 2 }'`（要求 `pwsh.exe` 在 `PATH` 中）。外层单引号防止 Bash 展开 `$`；复杂脚本用 `-File` 加 Windows 路径，或使用 UTF-16LE Base64 的 `-EncodedCommand`。子进程不保留 pwsh 状态，仍受父进程沙箱约束；遇到权限拒绝不要换 shell 重试。

默认继续使用 Bash 处理常规命令和 Coreutils；涉及 Windows 原生管理或 PowerShell 对象处理时使用 `pwsh`。无需取消本插件或在同一 shell provider 上切换方言。若当前会话只提供其中一种工具，就按实际可用的工具工作，并如实说明未验证的另一部分。

## 在项目中提供 AGENTS.md（范例）

将下面的短范例保存到目标项目根目录的 `AGENTS.md`，让 Agent 默认使用 Bash、仅在必要时使用 pwsh。`standard`、`ptc`、`cordis` 会自动加载项目指令；`minimal` 不会，需要把约定放入任务提示或另行配置指令插件。本仓库仅提供范例，不附带根 `AGENTS.md`。

```markdown
# AGENTS.md

- 读取、搜索和编辑文件优先使用专用工具。
- 需要 Shell 时默认用 `bash` 执行 Git、构建、测试和常规命令，不额外套 PowerShell。
- 仅在需要 PowerShell cmdlet、对象管道或 Windows 原生管理时使用 `pwsh`。
- Bash 使用 `/d/path` 等 Git Bash 路径；正确引用含空格的路径和字面通配符。
- 一次性调用不保留状态，持久 Shell 之间不共享状态；仅使用当前可用工具。
- 遇到权限或沙箱拒绝，不切换 Shell 绕过；按工具说明处理并报告。
- 修改后运行相关测试，简要说明结果和未验证项。
```

## 故障排查

解析失败时，执行器会抛出包含各组件状态的诊断信息：已经找到的组件会报告为 `已找到 Bash：<路径>` 或 `已找到 Coreutils 命令目录：<路径>`；未找到且显式配置了路径时指出该配置不存在、不可读取或不完整，未显式配置时列出实际检查过的候选路径/目录；有被跳过的非 POSIX bash 候选（如 WSL）时单独列出；最后给出安装指引与可配置字段。诊断语言随 `LC_ALL`/`LC_MESSAGES`/`LANG` 是否为 `zh*` 选择中文或英文。解析只检查候选存在且可读，不保证它一定能执行或能配合运行。遇到失败时：

1. 确认 `bash.exe` 可在 Git Bash/MSYS2 中直接运行。
2. 确认 Coreutils 命令目录中存在 `ls.exe`、`cat.exe`、`grep.exe`、`find.exe`（该目录本身必须直接包含它们）。
3. 在插件行中显式设置 `bashPath`、`coreutilsPath` 或 `coreutilsBinPath`，并确保显式路径存在；`coreutilsBinPath` 指向直接包含上述可执行文件的目录，`coreutilsPath` 可指向 `coreutils.exe` 或其安装目录。

仓库自带以下自检脚本（需要 Node.js 24.22.0 或更高；运行 `npm ci` 或 `npm install` 安装开发依赖后可用）：

```bash
node scripts/test-resolve.mjs   # 等价于 npm run test:runtime：验证 runtime 解析与真实 bash 执行
node scripts/probe.mjs          # 解析本机运行时并在其环境中探测 bash + Coreutils，输出 JSON
```

`probe.mjs` 可用环境变量 `DSH_BASH_PATH`、`DSH_COREUTILS_BIN` 覆盖待探测的 Bash 与 Coreutils 命令目录，打印解析结果、子进程输出与退出状态，并以探测到的命令状态退出。

## Windows 注意事项

Bash 命令使用 Bash 语法以及 Git Bash/MSYS2 的路径约定。Microsoft Coreutils 遵循 Windows 的 ACL 与进程语义，因此不要假设 POSIX 信号、`/dev/null`、Unix 权限以及所有 GNU 工具的行为与 Linux 上完全一致。

其它需要注意的差异：

- uutils `find` 在部分版本/调用方式下会按 Windows 习惯提前展开 `-name`/`-path` 等谓词中的通配符，可能让 `find . -name '*.txt'` 报 `unknown predicate` 之类错误；但并非所有版本都会复现：本机 Microsoft Coreutils 0.11.0（uutils find 0.10.0）上，在 PowerShell 与使用本插件相同运行环境的 Git Bash 中实测 `find . -name '*.txt'` 均正常返回 `.\sub\target.txt`（退出码 0），`-iname '*.TXT'` 也正常。默认 `findProvider: 'gnu'` 仍会用 GNU find shim 统一到 GNU findutils 语义；若想直接用 Coreutils 的 find，可设 `findProvider: 'coreutils'` 并针对所用版本验证所需谓词。找不到 GNU find 时的回退行为见上文。
- 相对路径的输出前缀不要写死：同一台机器实测 GNU find（经 shim）的 `find . -name '*.txt'` 输出 `./sub/target.txt`，而 Coreutils 的 `find .` 与 `grep -r x .` 输出 `.\sub\target.txt`、`.\sub\other.log:x`。前缀会随工具、版本与传入路径而变化，脚本应显式规范化路径分隔符，而不是按固定的 `./` 或 `.\` 前缀做字面匹配。
- 通过 `PATH` 发现的 bash 候选要求带 POSIX 仿真标记（`msys-2.0.dll`/`cygwin1.dll`，位于候选同目录或其上一级的 `usr\bin`），因此 WSL 启动器 `C:\Windows\System32\bash.exe` 会在 PATH 发现阶段被跳过；显式 `bashPath` 与内置的标准安装位置候选不做这项标记过滤。解析失败且有被跳过候选时，诊断信息会单独列出它们。

## 系统提示中的 Bash 能力声明

启用本插件后，预设会在 `bash` 工具旁挂载 `dsh-coreutils-bash/prompt`（补丁里的 `coreutils-bash-guidance` 行）。它用 `ctx.systemPrompt.section()` 注册一段系统提示（名称 `coreutils-bash:availability`，位置紧跟官方 `TOOL_BASH` 段），直接告诉模型：本机挂载了原生 Coreutils Bash 执行器、`bash` 工具可用、它不是 WSL 也不是转译层，以及何时用 `bash`、何时仍用 `pwsh`。因此不再需要靠 `AGENTS.md` 提示“可以调用 bash”。

- 声明是自校验的：只有本作用域内确实挂载了本插件的执行器（带 `runtime()` 接缝）且运行时能解析出 Bash 与完整 Coreutils 目录时才输出；解析失败、挂载的是官方 `bash-local`、或预设根本没有声明该能力时，该段输出为空并撤回，不会谎报。
- `standard` / `ptc` 声明一次性 `bash` 工具；`minimal` 只声明持久 Bash 终端后端（`terminals.listBackends()` 中存在 `coreutils-bash`）。
- 可用配置覆盖：`text`（自定义文案）、`order`（自定义位置）、`oneShot` / `persistent`（声明哪些能力）、`backendType`。
- 插件被禁用或卸载时，该段会按 `retirement` 文案撤回。

## 兼容性

2.7.1 按范围兼容 DSH **0.4.1 系列**：`engines.dsh` 与六个 DSH peer 均为 **`^0.4.1-alpha.1`**（新增 `@deepseek-ai/dsh-system-prompt`），Cordis / Schemastery peer 为 `~4.3.1-alpha.1` / `~3.21.1-alpha.1`。该范围接受 `0.4.1-alpha.1` 起的预发布版、`0.4.1` 正式版与后续 `0.4.x` 补丁版，不接受 `0.4.0`、`0.3.x` 或 `0.5.x`。**实测基线是 `0.4.1-alpha.1`（当前桌面安装版本），范围兼容不是对未来版本的测试保证。**开发依赖与锁文件固定这一基线，本地 `node_modules` 需 `npm install` 后才会刷新到 0.4.1。 2.7.1 修复了 `prompt.js` 的默认导出：Loader 的 `unwrapExports()` 优先取 `default`，裸函数会丢掉 `inject`/`Config`，导致新建会话时报 `cannot get property "systemPrompt" without inject`；该模块现在只用具名导出。

适配依据与边界：

- 组合补丁以官方 `@deepseek-ai/dsh-web-app@0.4.1-alpha.1` 的三个预设（standard / ptc / minimal）为基线，仅替换 Shell 行；所有非 Shell 配置由固定摘要与官方夹具校验，避免整份覆写导致新版工具或指令丢失。`chat` 不被覆写；0.4.1 已移除内置 `cordis` 预设，本插件对 `preset-cordis` 的覆盖行随之删除（Loader 会警告并跳过对已移除行的覆盖）。
- 按 0.4.1 官方布局同步：`ptc` 是默认智能体模式（order 1），`standard` 是传统模式（order 3、`availability: legacy`），`minimal` 为 `availability: hidden`；两个智能体预设都补上显式 `tool-cua` 行（standard 用 `exposedTool: cua_run_code`，ptc 用 `cua`），`ptc` 保留 `tool-registry-ptc`、`tool-cordis` 与按条件启用的 `tool-plugin-market`。
- 执行器继续委托官方 `SandboxBashExecutor` 的沙箱与生命周期，终端继续使用官方 `BashTerminalBackend` 的 PTY factory；模拟测试覆盖环境注入、失败关闭、取消、后台和终端启动接缝。
- `npm run test:matrix` 针对 `0.4.1-alpha.1` 安装独立同版依赖；本机真实 Bash/Coreutils、PowerShell 与原生文件结果协议另有自检脚本。模拟测试不创建真实 PTY，也不是 Windows ACL 沙箱端到端验收；不把原生结果协议测试当作 GUI 或 profile 安装验证。
- 安装时不会仅因宿主升级到范围内的版本而拒绝加载。组合补丁仍整份覆写官方预设，因此新宿主若改变接口或非 Shell 配置，需要同步迁移；建议升级后运行结构检查与执行链测试。检查器是开发诊断，不是安装时自动执行的兼容门禁。

- DSH `^0.4.1-alpha.1` 范围（含 `0.4.1-alpha.1`）：使用本仓库 2.7.1（或该版本发布后的 npm 包）。
- DSH `0.4.0-alpha.1`–`0.4.0`：继续使用 `dsh-coreutils-bash@2.6.0`；2.7.1 的预设补丁按 0.4.1 布局编写，不用于 0.4.0 宿主。
- DSH `0.3.0-rc.1`–`0.3.0-rc.5`：固定安装 `dsh-coreutils-bash@2.5.0`。
- 仍在使用 DSH `0.2.3-alpha.3`：固定安装 `dsh-coreutils-bash@2.1.0`。

升级 DSH 或核对新宿主时，可用 `npm pack @deepseek-ai/dsh-web-app@<目标版本>` 获取宿主包并解压，再运行 `node scripts/parse-patch.mjs --upstream <解压后的package目录>`。带 `--upstream` 时默认读取包 manifest 的版本；若同时给出 `--version`，两者必须一致。范围内的新版本只要实际结构与基线一致即可通过，不需要加入精确白名单；Shell 契约或非 Shell 配置漂移仍会失败。无 `--upstream` 时只检查固定 `0.4.1-alpha.1` 基线，不能仅用 `--version` 把旧夹具标成未来版本。结构检查不验证执行接口，仍需检查升级指南并运行执行链测试。

## 开发

在 Windows 上安装开发依赖后运行。需要 Node.js 24.22.0 或更高（`engines.node` 为 `>=24.22.0`，本机在 Node 24.22.0 上验证）；仓库带有 `package-lock.json`，优先用 `npm ci` 按锁文件安装，首次搭建或需要更新依赖时 `npm install` 同样可用：

```powershell
npm ci
npm test
npm run test:runtime
npm run test:pwsh
npm run test:matrix   # 可选：联网安装 0.4.1-alpha.1 独立依赖并验证执行器/终端接缝
npm run test:native   # 可选：在当前 DSH 环境中验证安装版本的原生文件结果协议
```

`npm test` 运行 `scripts/test-unit.mjs`、`scripts/test-executor.mjs`、`scripts/test-prompt.mjs`、`scripts/test-patch.mjs`、`scripts/test-compatibility.mjs` 与 `scripts/parse-patch.mjs`：检查预设结构，通过模拟的宿主进程验证 argv、环境、沙箱拒绝、取消、后台和持久终端启动，并验证有限版本范围及内嵌的官方预设夹具。`npm run test:runtime` 与 `npm run test:pwsh` 分别运行本机的 Bash/Coreutils 和 PowerShell；它们不是操作系统沙箱的端到端测试，且 `test:pwsh` 在找不到 `pwsh.exe` 时会跳过（退出码 0）。

- `scripts/test-unit.mjs` — `PATH` 大小写与环境改写（覆盖调用方同名变量但不修改输入对象）、GNU find shim 的内容校验/隔离缓存/刷新/临时文件清理、重命名 PATH 目录与 `coreutils.exe` 发行标记发现、引号及相对配置规范化、无效路径与无效 provider 的失败关闭、终端默认参数等单元检查。
- `scripts/test-executor.mjs` — 用模拟宿主验证全访问/受限模式的 argv 与策略、拒绝直接 argv 绕过、失败关闭、runner 失败优先、取消、后台读取/终止以及持久终端启动路径（不创建真实 PTY）；还覆盖 `program` 报告配置的 bash、运行时缓存在必需工具被移除或配置变化后重新校验、部分原始终端配置的默认值，以及终端枚举、`backendType` 与读取边界校验。
- `scripts/parse-patch.mjs` — 校验 Shell 行及三个预设的完整非 Shell 配置，对照固定基线或范围内的 `--upstream` 官方包；拒绝范围外版本和结构漂移。
- `scripts/test-patch.mjs` — 用官方基线夹具和临时变异副本测试范围内结构一致的接受、范围外拒绝、上游漂移、隔离、后端配对和非法参数；改写 manifest 版本的测试只验证范围处理，不代表已测试未来真实发行版。
- `scripts/test-compatibility.mjs` — 验证 engines 与 DSH peers 的 0.4.1 范围、预发布规则、0.3/0.5 拒绝及框架范围；由 `npm test` 调用。
- `scripts/test-matrix.mjs` —（`npm run test:matrix`）联网安装当前已审计宿主的独立依赖，核实没有 DSH 混版，再运行执行器/终端模拟测试；不修改仓库依赖或创建真实 PTY。
- 文件工具校验额外拒绝误改原生开关、替换/重复/移除官方文件工具及上游漂移。`npm run test:native` 通过当前 DSH 的官方模块验证原生文件结果协议；该测试仍锁定实测 `0.4.1-alpha.1`，不是安装门禁、界面截图或插件安装验收。新宿主需审计协议并更新测试基线，版本不匹配会明确失败。
- `scripts/test-resolve.mjs` —（`npm run test:runtime`）解析本机运行时并真实执行 Bash/Coreutils、GNU find 与 WSL 守卫检查；还用 `cygpath -w` 核实 `command -v ls` 确实落在解析出的 Coreutils 目录。
- `scripts/test-pwsh.mjs` —（`npm run test:pwsh`）原生 PowerShell 冒烟测试；找不到可用的 `pwsh.exe` 时跳过。
- `scripts/probe.mjs` — 在解析出的运行时环境中探测 Bash、Coreutils、GNU find 等命令并输出 JSON；支持 `DSH_BASH_PATH`、`DSH_COREUTILS_BIN`。
- `scripts/load-installed.mjs` — 从已安装 profile 解析并导入 `dsh-coreutils-bash/executor`、`dsh-coreutils-bash/terminal` 与 `dsh-coreutils-bash/prompt` 做导出冒烟检查；用法 `node scripts/load-installed.mjs <profile目录>`，或先设置 `DSH_PROFILE_DIR`。

## 开源协议

本项目基于 [MIT License](LICENSE) 开源。
