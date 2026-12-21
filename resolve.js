import { createHash, randomUUID } from 'node:crypto'
import { accessSync, constants, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, basename, resolve } from 'node:path'

const REQUIRED_UTILITIES = ['ls.exe', 'cat.exe', 'grep.exe', 'find.exe']
const DEFAULT_BASH_ARGS = ['--noprofile', '--norc', '-c']
const FIND_PROVIDERS = ['gnu', 'coreutils']
// Some uutils find versions expand wildcard predicates on Windows before
// parsing them. Shadow only find with the GNU executable shipped next to
// Bash for consistent predicate semantics; other utilities stay Coreutils.
const GNU_FIND_DIRECTORY = join(tmpdir(), 'dsh-coreutils-bash-gnu-find')
let warnedGnuFindUnavailable = false

function clean(value) {
  const unboxed = value !== null && typeof value === 'object' && typeof value.get === 'function' ? value.get() : value
  return typeof unboxed === 'string' ? unboxed.trim().replace(/^(?:"([\s\S]*)"|'([\s\S]*)')$/, (_, doubleQuoted, singleQuoted) => doubleQuoted ?? singleQuoted) : ''
}

function existingFile(value) {
  const path = clean(value)
  if (!path) return false
  try {
    const stat = statSync(path)
    accessSync(path, constants.R_OK)
    return stat.isFile() || stat.isSymbolicLink()
  } catch {
    return false
  }
}

function existingDirectory(value) {
  const path = clean(value)
  if (!path) return false
  try {
    const stat = statSync(path)
    accessSync(path, constants.R_OK)
    return stat.isDirectory()
  } catch {
    return false
  }
}

export function environmentPath(env = process.env) {
  const value = env.PATH ?? env.Path ?? Object.entries(env).find(([key]) => key.toLowerCase() === 'path')?.[1]
  return typeof value === 'string' ? value : ''
}

function pathEntries(env) {
  const raw = environmentPath(env)
  return raw.split(process.platform === 'win32' ? ';' : ':').map(clean).filter(Boolean)
}

function unique(values) {
  const seen = new Set()
  return values.filter((value) => {
    const key = process.platform === 'win32' ? value.toLowerCase() : value
    if (!value || seen.has(key)) return false
    seen.add(key)
    return true
  })
}

function posixBashDirectory(directory) {
  return existingFile(join(directory, 'msys-2.0.dll')) ||
    existingFile(join(directory, 'cygwin1.dll')) ||
    existingFile(join(directory, '..', 'usr', 'bin', 'msys-2.0.dll')) ||
    existingFile(join(directory, '..', 'usr', 'bin', 'cygwin1.dll'))
}

function executableCandidates(configured, env, names) {
  const configuredPath = clean(configured)
  if (configuredPath) return { candidates: [configuredPath], rejected: [] }
  const programFiles = clean(env.ProgramFiles) || 'C:\\Program Files'
  const localAppData = clean(env.LOCALAPPDATA) || join(clean(env.USERPROFILE) || '', 'AppData', 'Local')
  const pathCandidates = pathEntries(env).flatMap((entry) => names.map((name) => join(entry, name)))
  // PATH may expose the WSL bash launcher (C:\Windows\System32\bash.exe),
  // which cannot host this runtime: its bash translates neither Windows
  // paths nor the Coreutils directory. Require a POSIX emulation marker next
  // to (or one usr/bin away from) any bash discovered through PATH.
  const rejected = []
  const filtered = process.platform === 'win32'
    ? pathCandidates.filter((candidate) => {
        if (!existingFile(candidate)) return false
        if (posixBashDirectory(dirname(candidate))) return true
        rejected.push(candidate)
        return false
      })
    : pathCandidates
  return {
    candidates: unique([
      ...names.flatMap((name) => [
        join(programFiles, 'Git', 'usr', 'bin', name),
        join(programFiles, 'Git', 'bin', name),
        join(localAppData, 'Programs', 'Git', 'usr', 'bin', name),
        join(localAppData, 'Programs', 'Git', 'bin', name),
        join('C:\\msys64', 'usr', 'bin', name),
        join(clean(env.USERPROFILE) || '', 'scoop', 'apps', 'git', 'current', 'usr', 'bin', name)
      ]),
      ...filtered
    ]),
    rejected: unique(rejected)
  }
}

function configuredCoreutilsBinCandidates(value) {
  const configured = clean(value)
  if (!configured) return []
  if (existingFile(configured)) {
    const directory = dirname(configured)
    return unique([directory, join(directory, 'bin'), join(directory, 'cmd'), dirname(directory)])
  }
  if (existingDirectory(configured)) {
    return unique([configured, join(configured, 'bin'), join(configured, 'cmd')])
  }
  return [configured]
}

function coreutilsBinCandidates(config, env) {
  const configuredBin = clean(config?.coreutilsBinPath)
  const configured = clean(config?.coreutilsPath)
  const programFiles = clean(env.ProgramFiles) || 'C:\\Program Files'
  const localAppData = clean(env.LOCALAPPDATA) || join(clean(env.USERPROFILE) || '', 'AppData', 'Local')
  const roots = [
    join(programFiles, 'coreutils'),
    join(localAppData, 'Programs', 'coreutils'),
    join(clean(env.USERPROFILE) || '', 'scoop', 'apps', 'coreutils', 'current'),
    ...pathEntries(env).filter((entry) => /coreutils/i.test(entry))
  ]
  if (configuredBin) return [configuredBin]
  if (configured) return configuredCoreutilsBinCandidates(configured)
  return unique([
    ...roots.flatMap((root) => [root, join(root, 'bin'), join(root, 'cmd')]),
    // A renamed/custom PATH directory is also valid when its distribution
    // contains coreutils.exe. Do not mistake Git's GNU utilities for Coreutils.
    ...pathEntries(env).filter((entry) => coreutilsExecutableCandidates(entry).some(existingFile))
  ])
}

function coreutilsExecutableCandidates(directory) {
  return [join(directory, 'coreutils.exe'), join(dirname(directory), 'coreutils.exe')]
}

function configuredCoreutilsExecutable(configuredPath, coreutilsBinPath) {
  const configured = clean(configuredPath)
  if (existingFile(configured)) return resolve(configured)
  const candidates = [
    ...(existingDirectory(configured) ? coreutilsExecutableCandidates(configured) : []),
    ...coreutilsExecutableCandidates(coreutilsBinPath)
  ]
  const executable = candidates.find(existingFile)
  return executable ? resolve(executable) : null
}

function completeCoreutilsBin(path) {
  if (!existingDirectory(path)) return false
  return REQUIRED_UTILITIES.every((utility) => existingFile(join(path, utility)))
}

function gnuFindCandidates(bashDirectory) {
  return [
    join(bashDirectory, 'find.exe'),
    join(bashDirectory, '..', 'usr', 'bin', 'find.exe')
  ]
}

function digest(value) {
  return createHash('sha256').update(value).digest('hex')
}

export function ensureGnuFindShim(source, directory) {
  let staged
  let stagedStamp
  let matchesSource = () => false
  try {
    const sourcePath = clean(source)
    if (!sourcePath) return null
    const absoluteSource = resolve(sourcePath)
    const stat = statSync(absoluteSource)
    if (!stat.isFile()) return null
    const bytes = readFileSync(absoluteSource)
    const hash = digest(bytes)
    const stamp = JSON.stringify({ source: absoluteSource, size: bytes.length, mtimeMs: stat.mtimeMs, hash })
    // Immutable, source-specific default directories prevent two Git/MSYS
    // installations (or a running locked executable) from corrupting each other.
    const sourceKey = process.platform === 'win32' ? absoluteSource.toLowerCase() : absoluteSource
    directory = resolve(directory ?? join(GNU_FIND_DIRECTORY, digest(`${sourceKey}\0${hash}`).slice(0, 32)))
    const executable = join(directory, 'find.exe')
    const stampFile = join(directory, 'find.json')
    matchesSource = () => {
      try {
        const saved = JSON.parse(readFileSync(stampFile, 'utf8'))
        const savedSource = process.platform === 'win32' ? saved.source.toLowerCase() : saved.source
        // mtime is diagnostic metadata, not executable identity. Touching an
        // unchanged source must not try to replace a running Windows image.
        return savedSource === sourceKey && saved.size === bytes.length && saved.hash === hash && digest(readFileSync(executable)) === hash
      }
      catch { return false }
    }
    if (matchesSource()) return directory
    mkdirSync(directory, { recursive: true })
    const suffix = `${process.pid}.${randomUUID()}.tmp`
    staged = join(directory, `.find.exe.${suffix}`)
    stagedStamp = join(directory, `.find.json.${suffix}`)
    writeFileSync(staged, bytes, { flag: 'wx', mode: stat.mode & 0o777 })
    writeFileSync(stagedStamp, stamp, { flag: 'wx' })
    // Never remove a working executable before its replacement is ready.
    renameSync(staged, executable)
    renameSync(stagedStamp, stampFile)
    return directory
  } catch {
    // Another writer may have published this exact source while we staged.
    if (matchesSource()) return directory
    // An unknown or stale executable must not silently be placed on PATH.
    return null
  } finally {
    for (const path of [staged, stagedStamp]) {
      if (path) {
        try { rmSync(path, { force: true }) } catch { /* best-effort staging cleanup */ }
      }
    }
  }
}

function diagnostic({ bashCandidates, rejectedBashes = [], binCandidates, configuredBash, configuredCoreutils, invalidCoreutilsPath, bashPath, coreutilsBinPath, language }) {
  const bash = bashCandidates.length > 0 ? bashCandidates.join('\n  ') : '(none)'
  const bins = binCandidates.length > 0 ? binCandidates.join('\n  ') : '(none)'
  const skipped = rejectedBashes.length > 0
    ? (language === 'zh'
        ? `已跳过非 POSIX bash.exe（可能是 WSL）：\n  ${rejectedBashes.join('\n  ')}`
        : `Skipped non-POSIX bash.exe (likely WSL):\n  ${rejectedBashes.join('\n  ')}`)
    : ''
  if (language === 'zh') {
    return [
      'Coreutils Bash 不可用。',
      bashPath ? `已找到 Bash：${bashPath}` : configuredBash ? `配置的 bashPath 不存在或不可读取：${configuredBash}` : `已检查的 bash.exe 位置：\n  ${bash}`,
      ...(skipped ? [skipped] : []),
      invalidCoreutilsPath ? `配置的 coreutilsPath 不存在或不是可读取的文件/目录：${invalidCoreutilsPath}` : coreutilsBinPath ? `已找到 Coreutils 命令目录：${coreutilsBinPath}` : configuredCoreutils ? `配置的 Coreutils 路径不完整：${configuredCoreutils}` : `已检查的 Coreutils 命令目录：\n  ${bins}`,
      '请安装 Git for Windows 或 MSYS2 提供 bash.exe，并通过 winget install Microsoft.Coreutils 安装 Microsoft Coreutils。',
      '可在插件配置中设置 bashPath、coreutilsPath 或 coreutilsBinPath。'
    ].join('\n')
  }
  return [
    'Coreutils Bash is unavailable.',
    bashPath ? `Found Bash: ${bashPath}` : configuredBash ? `Configured bashPath does not exist or is not readable: ${configuredBash}` : `Checked bash.exe locations:\n  ${bash}`,
    ...(skipped ? [skipped] : []),
    invalidCoreutilsPath ? `Configured coreutilsPath does not exist or is not a readable file/directory: ${invalidCoreutilsPath}` : coreutilsBinPath ? `Found Coreutils command directory: ${coreutilsBinPath}` : configuredCoreutils ? `Configured Coreutils path is incomplete: ${configuredCoreutils}` : `Checked Coreutils command directories:\n  ${bins}`,
    'Install Git for Windows or MSYS2 for bash.exe, then install Microsoft Coreutils with: winget install Microsoft.Coreutils',
    'You can configure bashPath, coreutilsPath, or coreutilsBinPath in the plugin row.'
  ].join('\n')
}

export function resolveCoreutilsRuntime(config = {}, env = process.env) {
  const findProvider = clean(config.findProvider) || 'gnu'
  if (!FIND_PROVIDERS.includes(findProvider)) {
    throw new Error(`coreutils-bash: findProvider must be 'gnu' or 'coreutils', got '${findProvider}'`)
  }
  const { candidates: bashCandidates, rejected: rejectedBashes } = executableCandidates(config.bashPath, env, ['bash.exe', 'bash'])
  const foundBash = bashCandidates.find(existingFile)
  const bashPath = foundBash ? resolve(foundBash) : undefined
  const binCandidates = coreutilsBinCandidates(config, env)
  const foundBin = binCandidates.find(completeCoreutilsBin)
  const coreutilsBinPath = foundBin ? resolve(foundBin) : undefined
  const configuredCoreutilsPath = clean(config.coreutilsPath)
  const invalidCoreutilsPath = configuredCoreutilsPath && !existingFile(configuredCoreutilsPath) && !existingDirectory(configuredCoreutilsPath) ? configuredCoreutilsPath : undefined
  if (!bashPath || !coreutilsBinPath || invalidCoreutilsPath) {
    throw new Error(diagnostic({
      bashCandidates,
      rejectedBashes,
      binCandidates,
      configuredBash: clean(config.bashPath),
      configuredCoreutils: clean(config.coreutilsBinPath || config.coreutilsPath),
      invalidCoreutilsPath,
      bashPath,
      coreutilsBinPath,
      language: /^(zh|zh[-_])/i.test(env.LC_ALL || env.LC_MESSAGES || env.LANG || '') ? 'zh' : 'en'
    }))
  }
  const bashDirectory = dirname(bashPath)
  const coreutilsPath = configuredCoreutilsExecutable(configuredCoreutilsPath, coreutilsBinPath)
  let gnuFindDirectory = null
  if (findProvider === 'gnu') {
    const source = gnuFindCandidates(bashDirectory).find(existingFile)
    if (source) gnuFindDirectory = ensureGnuFindShim(source)
    if (!gnuFindDirectory && !warnedGnuFindUnavailable) {
      warnedGnuFindUnavailable = true
      console.warn(`[dsh-coreutils-bash] GNU find shim unavailable for ${bashPath}; using Coreutils find, whose wildcard predicates may fail on Windows`)
    }
  }
  return {
    bashPath,
    bashDirectory,
    coreutilsBinPath,
    coreutilsPath,
    findProvider,
    gnuFindDirectory
  }
}

export function runtimeFingerprint(runtime) {
  const paths = [runtime.bashPath, ...REQUIRED_UTILITIES.map((name) => join(runtime.coreutilsBinPath, name))]
  if (runtime.coreutilsPath) paths.push(runtime.coreutilsPath)
  if (runtime.findProvider === 'gnu') {
    paths.push(...gnuFindCandidates(runtime.bashDirectory))
    if (runtime.gnuFindDirectory) paths.push(join(runtime.gnuFindDirectory, 'find.exe'), join(runtime.gnuFindDirectory, 'find.json'))
  }
  return JSON.stringify(paths.map((path) => {
    try {
      accessSync(path, constants.R_OK)
      const stat = statSync(path)
      return [path, stat.isFile(), stat.size, stat.mtimeMs, stat.ctimeMs]
    } catch { return [path, null] }
  }))
}

export function runtimeNeedsRetry(runtime) {
  // A missing GNU installation is stable until its candidate files change,
  // but temporary failure to publish an existing source is not a cache hit.
  return runtime.findProvider === 'gnu' && !runtime.gnuFindDirectory && gnuFindCandidates(runtime.bashDirectory).some(existingFile)
}

export function prependRuntimePath(runtime, existingPath = '') {
  const separator = process.platform === 'win32' ? ';' : ':'
  const shadowFind = runtime.gnuFindDirectory && existingFile(join(runtime.gnuFindDirectory, 'find.exe'))
  return unique([
    ...(shadowFind ? [runtime.gnuFindDirectory] : []),
    runtime.coreutilsBinPath,
    runtime.bashDirectory,
    ...String(existingPath).split(separator).map(clean)
  ]).join(separator)
}

export function runtimeEnvironment(runtime, env = {}) {
  const result = { ...env }
  const pathKey = Object.keys(result).find((key) => key.toLowerCase() === 'path')
  const existingPath = pathKey === undefined ? environmentPath() : environmentPath(result)
  // Node sorts environment keys on Windows and keeps only one PATH spelling.
  for (const key of Object.keys(result)) {
    if (['path', 'dsh_coreutils_bash', 'dsh_coreutils_bin'].includes(key.toLowerCase())) delete result[key]
  }
  return {
    ...result,
    PATH: prependRuntimePath(runtime, existingPath),
    DSH_COREUTILS_BASH: '1',
    DSH_COREUTILS_BIN: runtime.coreutilsBinPath
  }
}

export function bashCommandArgv(runtime, command) {
  return [runtime.bashPath, ...DEFAULT_BASH_ARGS, command]
}

export function terminalShellArgs(config) {
  const args = Array.isArray(config?.shellArgs) ? config.shellArgs.filter((value) => typeof value === 'string') : []
  return args.length > 0 ? args : ['--noprofile', '--norc', '-i']
}

export function runtimeSummary(runtime) {
  return `${basename(runtime.bashPath)} + ${runtime.coreutilsBinPath}`
}
