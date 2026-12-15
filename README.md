# Coreutils Bash for DeepSeek Harness

[简体中文](README.md) | [English](README.en.md)

这个 Bundle 将 DeepSeek Harness（DSH）在 Windows 上的 Bash 工具切换为由 Microsoft Coreutils 支持的原生 Bash，同时保留官方 PowerShell 能力。标准/ptc/cordis 预设同时提供一次性 `bash` 与 `pwsh`；minimal 预设同时提供持久 Bash 与持久 PowerShell。

## 工作原理

Bundle 通过一份 [cordis.patch.yml](cordis.patch.yml) 补丁层接入 DSH 的标准组合流程：

- 保留根组合中的 `pwsh-sandbox` 执行器（`@deepseek-ai/dsh-pwsh-sandbox`），供 permission-presets 使用；每个可执行 Agent 预设再建立两个互不共享 `ctx.shell` 的隔离组：官方 `pwsh-sandbox` + `tool-pwsh`，以及本包的 `coreutils-bash-sandbox` + `tool-bash`。这样 Bash 和 PowerShell 各自保留完整的沙箱、审批与工具语义，不会因为两个 provider 注册在同一作用域而冲突。
- 重写 `standard`、`ptc`、`cordis`、`minimal` 四个内置预设的 Shell 行：前三者同时启用 `tool-bash` 与官方 `tool-pwsh`，minimal 同时启用持久 Bash 与官方 `tool-pwsh-persistent`；Bash 与 PowerShell 分别位于独立的 `shell`/`terminals` 隔离域。
- 向持久终端组（`optional-persistent-terminals`，来自官方终端 Bundle）注册 `coreutils-bash` 后端；该 Bundle 未启用时此插入被跳过并给出警告，不影响其余功能。
- 只有 Bash 子进程的 `PATH` 最前面会依次加上运行时目录——默认先是 GNU find shim 目录，然后是 Coreutils 命令目录和 bash 所在目录——并设置 `DSH_COREUTILS_BASH=1`、`DSH_COREUTILS_BIN`；原生 pwsh 的命令解析环境不受影响。
- 默认 `findProvider: 'gnu'`：uutils find 在 Windows 上会自行展开 `-name` 的通配符，`find . -name '*.txt'` 必定报错，因此把 bash 旁自带的 GNU `find.exe` 复制到系统临时目录下的单文件目录并置于 PATH 最前；仅遮蔽这一个二进制，其余工具仍由 Coreutils 提供。设为 `'coreutils'` 恢复纯 Coreutils 行为。

Harness 现有的沙箱模式、审批流程、超时预算、输出限制、取消机制和进程清理均保持生效。

## 前置要求

- Windows（本 Bundle 只在 Windows 上有意义）。
- Git for Windows 或 MSYS2，提供 `bash.exe`。
- Microsoft Coreutils，可通过 `winget install Microsoft.Coreutils` 安装。
- 通过 CLI 标准流程安装时需要 `pnpm` 在 `PATH` 中。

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

不指定版本时安装 npm 的 `latest` 版本；需要固定版本时使用：

```bash
dsh plugin add dsh-coreutils-bash@2.2.0
```

支持的安装 spec：

| 形式 | 示例 |
| --- | --- |
| npm（推荐，latest） | `dsh-coreutils-bash` |
| npm（固定版本） | `dsh-coreutils-bash@2.0.0` |
| 本地目录（绝对路径） | `D:\github\dsh-coreutils-bash` |
| GitHub 仓库 | `github:fqscfqj/dsh-coreutils-bash` |
| Git URL | `git+https://github.com/fqscfqj/dsh-coreutils-bash.git` |

GitHub / Git URL 安装跟随仓库默认分支，可能包含尚未发布到 npm 的改动。

安装即默认启用。安装与启用会作用于该 profile 下的所有会话；`plugin_manager` 工具操作需要 `danger-full-access` 权限或当次审批。若依赖已存在（例如此前以 `link:` 方式手工接入），标准安装会报告 `already-installed`，先移除再安装即可走完整流程。

补充说明：

- 从本地目录安装时以 pnpm `link:` 方式接入，安装日志中的 peer dependencies WARN 属预期现象——这些 peer 由 DSH 运行时自身提供，不影响使用；GitHub / Git URL 安装为复制安装，不会出现该警告。
- 安装作用于整个 profile；以安装操作返回的 `application` 和 `nextStep` 为准。显示 `applied` 时不需要重启。

### 验证安装

在任意会话的 Bash 工具中执行：

```bash
echo "$DSH_COREUTILS_BASH"; command -v ls; ls --version; command -v find; find --version
```

预期输出 `DSH_COREUTILS_BASH=1`、Coreutils 目录下的 `ls`、`ls (uutils coreutils) …` 版本行，以及（默认 `findProvider` 下）临时 shim 目录中的 `find` 与 `find (GNU findutils) …` 版本行。

## 配置

默认解析器会检查常见的 Git for Windows、MSYS2 和 Microsoft Coreutils 安装位置（`C:\Program Files\Git`、`C:\msys64`、`C:\Program Files\coreutils`、`%LOCALAPPDATA%\Programs\coreutils`、scoop 及 `PATH`）。如果安装位置非标准，可以在插件行中覆盖以下字段：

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
| `coreutilsPath` | 自动解析 | `coreutils.exe` 可执行文件路径；无标准位置时显式设置 |
| `coreutilsBinPath` | 自动解析 | Coreutils 命令目录，必须包含 `ls.exe`、`cat.exe`、`grep.exe`、`find.exe` |
| `findProvider` | `gnu` | `gnu`：用 bash 旁的 GNU find 遮蔽 Coreutils 的 find（uutils `-name` 在 Windows 有缺陷）；`coreutils`：保持纯 Coreutils |

### 终端后端（`dsh-coreutils-bash/terminal`）

除同样的 `bashPath` / `coreutilsPath` / `coreutilsBinPath` / `findProvider` 覆盖外，还支持：

| 字段 | 默认 | 说明 |
| --- | --- | --- |
| `backendType` | `coreutils-bash` | 注册到 `ctx.terminals` 的后端名 |
| `shellDialect` | `bash` | 仅支持 `bash` |
| `shellPath` / `shellArgs` | 由 runtime 推导 | 覆盖 shell 启动命令与参数 |
| `rows` / `cols` | `40` / `160` | PTY 初始尺寸 |
| `scrollbackLines` / `scrollbackMaxBytes` | `10000` / 4 MiB | 回滚缓冲 |
| `maxReadBytes` | `262144` | 单次读取上限（不得大于回滚字节上限） |
| `pollIntervalMs` / `exactProbeAfterMs` | `50` / `150` | 就绪轮询 |
| `idleSilenceMs` / `handoffGraceMs` | `3000` / `500` | 静默与交接宽限 |
| `promptTailGraceMs` | `0` | 提示符尾随容忍 |
| `timeoutMs` | `30000` | 启动就绪超时 |
| `disposeGraceMs` | `3000` | 关闭宽限 |

## 预设行为

- `standard`、`ptc` 和 `cordis` 同时提供一次性 `bash` 与 `pwsh`，每次调用都是新进程。
- `minimal` 同时提供持久 `bash` 与 `pwsh`：Bash 的 `cd`、`export`、函数和 PowerShell 的变量、函数、已导入模块各自保留；两者不共享当前目录或进程内状态。
- `chat` 保持宿主内置版本不变：它不包含 Shell 工具，本包只改写其余四个预设的 Shell 行，不新增也不删除预设。
- 官方持久终端面板在 Windows 上优先选择 `pwsh`、其次 `powershell`。本包另行注册类型为 `coreutils-bash` 的后端，不更改面板的首选 Shell。

## 保留 PowerShell 能力

在 `pwsh` 工具中直接使用 PowerShell 语法，不经过 Bash 解析。例如，对象从创建、筛选到取属性都留在同一个 PowerShell 管道中：

```powershell
1, 2, 3 | ForEach-Object { [pscustomobject]@{ Value = $_; Double = $_ * 2 } } |
  Where-Object Double -gt 2 | Select-Object Value, Double | ConvertTo-Json -Compress
```

cmdlet、模块、Windows 路径、`$env:NAME`、注册表 provider 和 PowerShell 内的对象管道仍由原生 PowerShell 提供。本插件不把这些能力翻译成 Bash，也不重新实现 PowerShell 执行器。

边界与原生 DSH 一致：

- 一次性 `pwsh` 使用 `-NoProfile`，不会自动加载用户 profile；需要的模块应在命令中显式 `Import-Module`。跨调用状态使用 minimal 的持久 `pwsh` 或官方 PowerShell 持久终端。
- `read-only` 的 ConstrainedLanguage 限制 .NET 非核心类型、`Add-Type`、COM、反射等能力；workspace-write 或主机策略也可能限制操作。保留 pwsh 不会绕过沙箱或获得管理员权限。
- 跨 Bash/PowerShell 进程传递的是字节/文本，不是活对象；需要结构化结果时显式 `ConvertTo-Json`，回到 PowerShell后再 `ConvertFrom-Json`。
- 旧版或仅有 Bash 的会话仍可显式启动子进程：`pwsh.exe -NoLogo -NoProfile -NonInteractive -Command '$items = 1, 2, 3; $items | ForEach-Object { $_ * 2 }'`。外层单引号防止 Bash 展开 `$`；复杂脚本用 `-File` 加 Windows 路径或 UTF-16LE Base64 `-EncodedCommand`。子进程不保留 pwsh 状态，仍受父进程沙箱约束；遇到权限拒绝不要换 shell 重试。

默认继续使用 Bash 处理常规命令和 Coreutils；涉及 Windows 原生管理或 PowerShell 对象处理时使用 `pwsh`。无需取消本插件或在同一 shell provider 上切换方言。

## 故障排查

解析失败时，执行器会抛出包含以下内容的诊断信息：实际检查过的 `bash.exe` 候选路径、检查过的 Coreutils 命令目录、以及安装指引。遇到时：

1. 确认 `bash.exe` 可在 Git Bash/MSYS2 中直接运行。
2. 确认 Coreutils 命令目录中存在 `ls.exe`、`cat.exe`、`grep.exe`、`find.exe`。
3. 在插件行中显式设置 `bashPath`、`coreutilsPath` 或 `coreutilsBinPath`。

仓库自带两个自检脚本（需要 Node.js）：

```bash
node scripts/test-resolve.mjs   # 验证 runtime 解析与真实 bash 执行
node scripts/probe.mjs          # 在受控 PATH 下探测 bash + Coreutils 组合
```

## Windows 注意事项

Bash 命令使用 Bash 语法以及 Git Bash/MSYS2 的路径约定。Microsoft Coreutils 遵循 Windows 的 ACL 与进程语义，因此不要假设 POSIX 信号、`/dev/null`、Unix 权限以及所有 GNU 工具的行为与 Linux 上完全一致。

其它已验证的差异：

- uutils `find` 会按 Windows 习惯自行展开 `-name`/`-path` 等谓词的通配符，`find . -name '*.txt'` 报 `unknown predicate`；`-iname` 不受影响。默认 `findProvider: 'gnu'` 已用 GNU find 遮蔽规避。`find`/`grep -r` 的相对路径输出前缀是 `.\` 而非 `./`。
- 通过 PATH 发现的 bash 候选要求带 POSIX 仿真标记（`msys-2.0.dll`/`cygwin1.dll`，位于同目录或其 `usr\bin`），因此 WSL 启动器 `C:\Windows\System32\bash.exe` 会被跳过；解析失败的诊断信息会列出被跳过的候选。

## 兼容性

2.3.1 支持 DSH `0.3.0-rc.1` 与 `0.3.0-rc.2`（已与官方 rc.2 包逐项比对，四个预设的非 Shell 配置完全一致；rc.2 仅新增本包不触碰的 `chat` 预设），并覆盖 `^0.3.0-rc.1` 范围内的后续 `0.3.x`（含 `0.3.0` 正式版）。本包会替换四个内置预设的完整配置；只验证 Shell 命令可执行，不足以证明其他 DSH 版本的预设和沙箱行为兼容。宿主升级会改动预设清单，例如 0.3.0 新增 `chat` 预设，本包镜像的 `ptc`/`minimal`/`cordis` 序号随之后移，因此每个 DSH 版本都需要对应的插件版本；仍在使用旧宿主的用户请固定安装 `dsh-coreutils-bash@2.1.0`（DSH `0.2.3-alpha.3`）。

升级 DSH 时，可用 `npm pack @deepseek-ai/dsh-web-app@<目标版本>` 获取宿主包并解压，再运行 `node scripts/parse-patch.mjs --upstream <解压后的package目录> --version <目标版本>`（不传 `--version` 时按基线 `0.3.0-rc.1` 校验）。它逐项比较四个预设的所有非 Shell 配置，包括顺序和 Loader 表达式。

## 开发

在 Windows 上安装开发依赖后运行：

```powershell
npm install
npm test
npm run test:runtime
npm run test:pwsh
```

`npm test` 检查预设结构，并通过模拟的宿主进程验证 argv、环境、沙箱拒绝、取消、后台和持久终端启动。后两条命令分别运行本机的 Bash/Coreutils 和 PowerShell；它们不是操作系统沙箱的端到端测试。
- `scripts/test-resolve.mjs` — runtime 解析与真实 bash 执行的自检。
- `scripts/probe.mjs` — 受控 PATH 环境下的 bash + Coreutils 探测。
- `scripts/load-installed.mjs` — 从已安装 profile 加载执行器模块做冒烟检查。

## 开源协议

本项目基于 [MIT License](LICENSE) 开源。
