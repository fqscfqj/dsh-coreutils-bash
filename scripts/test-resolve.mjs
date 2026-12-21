import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { accessSync, constants, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { bashCommandArgv, resolveCoreutilsRuntime, runtimeEnvironment } from '../resolve.js'

const runtime = resolveCoreutilsRuntime()
assert.match(runtime.bashPath, /bash\.exe$/i)
for (const name of ['ls.exe', 'cat.exe', 'grep.exe', 'find.exe']) accessSync(join(runtime.coreutilsBinPath, name), constants.R_OK)
assert.equal(bashCommandArgv(runtime, 'printf ok')[0], runtime.bashPath)
assert.equal(bashCommandArgv(runtime, 'printf ok').at(-1), 'printf ok')
assert.equal(runtime.findProvider, 'gnu')
const runtimePath = runtimeEnvironment(runtime, { PATH: 'C:/Windows/System32' }).PATH.split(delimiter)
if (runtime.gnuFindDirectory) {
  assert.equal(runtimePath[0], runtime.gnuFindDirectory)
  assert.equal(runtimePath[1], runtime.coreutilsBinPath)
} else {
  assert.equal(runtimePath[0], runtime.coreutilsBinPath)
}
assert.throws(() => resolveCoreutilsRuntime({ findProvider: 'busybox' }), /findProvider/)
assert.equal(resolveCoreutilsRuntime({ bashPath: `'${runtime.bashPath}'`, coreutilsBinPath: `'${runtime.coreutilsBinPath}'` }).bashPath, runtime.bashPath)
assert.throws(() => resolveCoreutilsRuntime({ bashPath: runtime.bashPath, coreutilsBinPath: runtime.coreutilsBinPath, coreutilsPath: 'C:/missing/coreutils.exe' }), /coreutilsPath does not exist/)
assert.throws(() => resolveCoreutilsRuntime({ bashPath: 'C:/missing/bash.exe', coreutilsBinPath: 'C:/missing' }, { ...process.env, LANG: 'zh_CN.UTF-8' }), /Coreutils Bash 不可用/)

const script = String.raw`set -euo pipefail; printf 'coreutils-bash-ok\n'; printf 'marker=%s\n' "$DSH_COREUTILS_BASH"; command -v ls; printf 'beta\nalpha\n' | sort; printf '%s\n' '中文'`
const env = runtimeEnvironment(runtime, process.env)
const result = spawnSync(runtime.bashPath, ['--noprofile', '--norc', '-c', script], { env, encoding: 'utf8', timeout: 15000, windowsHide: true })
assert.equal(result.error, undefined, result.error?.message)
assert.equal(result.status, 0, result.stderr)
assert.match(result.stdout, /coreutils-bash-ok/)
assert.match(result.stdout, /marker=1/)
const actualLs = result.stdout.split('\n').find(line => /[\\/]ls(?:\.exe)?$/.test(line))
assert.ok(actualLs, 'command -v ls must resolve a path')
const resolvedLs = spawnSync(runtime.bashPath, ['--noprofile', '--norc', '-c', 'cygpath -w "$(command -v ls)"'], { env, encoding: 'utf8', timeout: 15000, windowsHide: true })
assert.equal(resolvedLs.error, undefined, resolvedLs.error?.message)
assert.equal(resolvedLs.status, 0, resolvedLs.stderr)
assert.equal(resolvedLs.stdout.trim().replace(/\.exe$/i, '').toLowerCase(), join(runtime.coreutilsBinPath, 'ls').toLowerCase())
assert.match(result.stdout, /alpha\nbeta/)
assert.match(result.stdout, /中文/)

if (runtime.gnuFindDirectory) {
  const findWork = mkdtempSync(join(tmpdir(), 'coreutils-gnu-find-test-'))
  try {
    mkdirSync(join(findWork, 'sub'), { recursive: true })
    writeFileSync(join(findWork, 'sub', 'target.txt'), 'content')
    writeFileSync(join(findWork, 'sub', 'other.log'), 'content')
    const findScript = String.raw`set -euo pipefail; find --version; find "$1" -name '*.txt'`
    const findResult = spawnSync(runtime.bashPath, ['--noprofile', '--norc', '-c', findScript, 'bash', findWork], { env, encoding: 'utf8', timeout: 15000, windowsHide: true })
    assert.equal(findResult.error, undefined, findResult.error?.message)
    assert.equal(findResult.status, 0, findResult.stderr)
    assert.match(findResult.stdout, /GNU findutils/)
    assert.match(findResult.stdout, /target\.txt/)
    assert.doesNotMatch(findResult.stdout, /other\.log/)
  } finally {
    rmSync(findWork, { recursive: true, force: true })
  }
}

const root = mkdtempSync(join(tmpdir(), 'coreutils-path-test-'))
try {
  const bash = join(root, 'bash.exe')
  writeFileSync(bash, '')
  const coreutils = join(root, 'custom-coreutils')
  const bin = join(coreutils, 'bin')
  mkdirSync(bin, { recursive: true })
  for (const name of ['ls.exe', 'cat.exe', 'grep.exe', 'find.exe']) writeFileSync(join(bin, name), '')
  const executable = join(coreutils, 'coreutils.exe')
  writeFileSync(executable, '')
  accessSync(executable, constants.R_OK)
  const custom = resolveCoreutilsRuntime({ bashPath: bash, coreutilsPath: executable })
  assert.equal(custom.coreutilsBinPath, bin)
  assert.equal(custom.coreutilsPath, executable)
  const fromDirectory = resolveCoreutilsRuntime({ bashPath: bash, coreutilsPath: coreutils })
  assert.equal(fromDirectory.coreutilsBinPath, bin)
  assert.equal(fromDirectory.coreutilsPath, executable)
  assert.equal(fromDirectory.findProvider, 'gnu')
  assert.equal(fromDirectory.gnuFindDirectory, null)
  const pureCoreutils = resolveCoreutilsRuntime({ bashPath: bash, coreutilsPath: executable, findProvider: 'coreutils' })
  assert.equal(pureCoreutils.findProvider, 'coreutils')
  assert.equal(pureCoreutils.gnuFindDirectory, null)
} finally {
  rmSync(root, { recursive: true, force: true })
}

const wslRoot = mkdtempSync(join(tmpdir(), 'coreutils-wsl-guard-test-'))
try {
  const wslBash = join(wslRoot, 'bash.exe')
  writeFileSync(wslBash, '')
  const isolatedEnv = {
    ...process.env,
    PATH: wslRoot,
    ProgramFiles: join(wslRoot, 'missing-program-files'),
    LOCALAPPDATA: join(wslRoot, 'missing-local-appdata'),
    USERPROFILE: join(wslRoot, 'missing-user-profile')
  }
  assert.throws(() => resolveCoreutilsRuntime({}, isolatedEnv), /WSL/)
} finally {
  rmSync(wslRoot, { recursive: true, force: true })
}

assert.throws(() => resolveCoreutilsRuntime({ bashPath: 'C:/missing/bash.exe', coreutilsBinPath: 'C:/missing' }), /Coreutils Bash is unavailable/)
console.log(JSON.stringify({ runtime, stdout: result.stdout }, null, 2))
