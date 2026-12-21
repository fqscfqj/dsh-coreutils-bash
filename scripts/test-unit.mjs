import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join, relative } from 'node:path'
import test from 'node:test'
import { ensureGnuFindShim, environmentPath, prependRuntimePath, resolveCoreutilsRuntime, runtimeEnvironment, terminalShellArgs } from '../resolve.js'

test('environmentPath accepts Windows Path casing', () => {
  assert.equal(environmentPath({ Path: 'C:\\Windows\\System32', other: 'value' }), 'C:\\Windows\\System32')
  assert.equal(environmentPath({ PATH: 'first', Path: 'second' }), 'first')
  assert.equal(environmentPath({}), '')
})

test('runtimeEnvironment replaces every PATH spelling and prepends runtime tools', () => {
  const runtime = { coreutilsBinPath: 'C:\\coreutils\\bin', bashDirectory: 'C:\\Git\\usr\\bin' }
  const env = runtimeEnvironment(runtime, { Path: 'C:\\Windows\\System32', DSH_TEST: '1' })
  assert.equal(env.PATH, ['C:\\coreutils\\bin', 'C:\\Git\\usr\\bin', 'C:\\Windows\\System32'].join(delimiter))
  assert.equal(env.Path, undefined)
  assert.equal(env.DSH_TEST, '1')
  assert.equal(env.DSH_COREUTILS_BASH, '1')
  assert.equal(env.DSH_COREUTILS_BIN, runtime.coreutilsBinPath)
})

test('runtimeEnvironment keeps the caller PATH when no override is passed', () => {
  const runtime = { coreutilsBinPath: 'C:\\coreutils\\bin', bashDirectory: 'C:\\Git\\usr\\bin' }
  const env = runtimeEnvironment(runtime)
  assert.ok(env.PATH.startsWith(['C:\\coreutils\\bin', 'C:\\Git\\usr\\bin', ''].join(delimiter)))
})

test('terminalShellArgs keeps explicit arguments and supplies safe defaults', () => {
  assert.deepEqual(terminalShellArgs({ shellArgs: ['--login', '-i'] }), ['--login', '-i'])
  assert.deepEqual(terminalShellArgs({ shellArgs: ['--login', 1, null] }), ['--login'])
  assert.deepEqual(terminalShellArgs({}), ['--noprofile', '--norc', '-i'])
})

test('prependRuntimePath removes duplicate entries case-insensitively on Windows', () => {
  const runtime = { coreutilsBinPath: 'C:\\Coreutils\\bin', bashDirectory: 'C:\\Git\\usr\\bin' }
  const duplicate = process.platform === 'win32' ? 'c:\\coreutils\\bin' : runtime.coreutilsBinPath
  const result = prependRuntimePath(runtime, [duplicate, 'C:\\Windows'].join(delimiter))
  assert.equal(result, ['C:\\Coreutils\\bin', 'C:\\Git\\usr\\bin', 'C:\\Windows'].join(delimiter))
})

test('prependRuntimePath shadows Coreutils find with the GNU shim directory', () => {
  const directory = mkdtempSync(join(tmpdir(), 'dsh-gnu-shim-test-'))
  try {
    writeFileSync(join(directory, 'find.exe'), 'stub')
    const runtime = { coreutilsBinPath: 'C:\\coreutils\\bin', bashDirectory: 'C:\\Git\\usr\\bin', gnuFindDirectory: directory }
    assert.equal(prependRuntimePath(runtime, 'C:\\Windows'), [directory, 'C:\\coreutils\\bin', 'C:\\Git\\usr\\bin', 'C:\\Windows'].join(delimiter))
    const missing = { coreutilsBinPath: 'C:\\coreutils\\bin', bashDirectory: 'C:\\Git\\usr\\bin', gnuFindDirectory: 'C:\\missing-gnu-find' }
    assert.equal(prependRuntimePath(missing, 'C:\\Windows'), ['C:\\coreutils\\bin', 'C:\\Git\\usr\\bin', 'C:\\Windows'].join(delimiter))
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test('runtimeEnvironment puts the GNU shim before Coreutils', () => {
  const directory = mkdtempSync(join(tmpdir(), 'dsh-gnu-shim-env-test-'))
  try {
    writeFileSync(join(directory, 'find.exe'), 'stub')
    const runtime = { coreutilsBinPath: 'C:\\coreutils\\bin', bashDirectory: 'C:\\Git\\usr\\bin', gnuFindDirectory: directory }
    const env = runtimeEnvironment(runtime, { Path: 'C:\\Windows\\System32' })
    assert.equal(env.PATH, [directory, 'C:\\coreutils\\bin', 'C:\\Git\\usr\\bin', 'C:\\Windows\\System32'].join(delimiter))
    assert.equal(env.DSH_COREUTILS_BIN, runtime.coreutilsBinPath)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test('ensureGnuFindShim copies GNU find once and refreshes on source change', () => {
  const directory = mkdtempSync(join(tmpdir(), 'dsh-gnu-copy-test-'))
  try {
    const source = join(directory, 'find.exe')
    const shimDirectory = join(directory, 'shim')
    writeFileSync(source, 'one')
    const shim = ensureGnuFindShim(source, shimDirectory)
    assert.ok(shim)
    assert.equal(readFileSync(join(shim, 'find.exe'), 'utf8'), 'one')
    assert.equal(ensureGnuFindShim(source, shimDirectory), shim)
    writeFileSync(source, 'two again')
    assert.equal(ensureGnuFindShim(source, shimDirectory), shim)
    assert.equal(readFileSync(join(shim, 'find.exe'), 'utf8'), 'two again')
    assert.equal(ensureGnuFindShim(join(directory, 'missing.exe'), join(directory, 'fresh')), null)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

function runtimeFixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'dsh-runtime-unit-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const bashPath = join(root, 'bash.exe')
  const coreutilsBinPath = join(root, 'renamed tools')
  mkdirSync(coreutilsBinPath)
  writeFileSync(bashPath, '')
  for (const name of ['ls.exe', 'cat.exe', 'grep.exe', 'find.exe']) writeFileSync(join(coreutilsBinPath, name), '')
  const config = { bashPath, coreutilsBinPath, findProvider: 'coreutils' }
  const env = { PATH: coreutilsBinPath, ProgramFiles: join(root, 'pf'), LOCALAPPDATA: join(root, 'local'), USERPROFILE: join(root, 'user') }
  return { root, bashPath, coreutilsBinPath, config, env }
}

test('discovers a renamed PATH directory containing a Coreutils distribution', (t) => {
  const f = runtimeFixture(t)
  writeFileSync(join(f.coreutilsBinPath, 'coreutils.exe'), '')
  const runtime = resolveCoreutilsRuntime({ bashPath: f.bashPath, findProvider: 'coreutils' }, f.env)
  assert.equal(runtime.coreutilsBinPath, f.coreutilsBinPath)
  assert.equal(runtime.coreutilsPath, join(f.coreutilsBinPath, 'coreutils.exe'))
})

test('does not mistake an unmarked GNU PATH directory for Coreutils', (t) => {
  const f = runtimeFixture(t)
  assert.throws(() => resolveCoreutilsRuntime({ bashPath: f.bashPath, findProvider: 'coreutils' }, f.env), /Coreutils Bash is unavailable/)
})

test('normalizes quoted relative configuration and does not invent coreutils.exe', (t) => {
  const f = runtimeFixture(t)
  const runtime = resolveCoreutilsRuntime({
    ...f.config,
    bashPath: `'${relative(process.cwd(), f.bashPath)}'`,
    coreutilsBinPath: `"${relative(process.cwd(), f.coreutilsBinPath)}"`
  })
  assert.equal(runtime.bashPath, f.bashPath)
  assert.equal(runtime.coreutilsBinPath, f.coreutilsBinPath)
  assert.equal(runtime.coreutilsPath, null)
})

test('explicit invalid paths and invalid providers fail instead of silently falling back', (t) => {
  const f = runtimeFixture(t)
  assert.throws(() => resolveCoreutilsRuntime({ ...f.config, bashPath: join(f.root, 'missing.exe') }), /bashPath/)
  assert.throws(() => resolveCoreutilsRuntime({ ...f.config, coreutilsBinPath: join(f.root, 'missing') }), /Coreutils path is incomplete/)
  assert.throws(() => resolveCoreutilsRuntime({ ...f.config, coreutilsPath: join(f.root, 'missing.exe') }), /coreutilsPath/)
  assert.throws(() => resolveCoreutilsRuntime({ ...f.config, findProvider: 'busybox' }), /findProvider/)
})

test('diagnostics distinguish found components from the failed configured path', (t) => {
  const f = runtimeFixture(t)
  assert.throws(() => resolveCoreutilsRuntime({ ...f.config, coreutilsBinPath: join(f.root, 'missing') }), (error) => {
    assert.match(error.message, /Found Bash:/)
    assert.doesNotMatch(error.message, /bashPath does not exist/)
    return true
  })
  assert.throws(() => resolveCoreutilsRuntime({ ...f.config, bashPath: join(f.root, 'missing') }), (error) => {
    assert.match(error.message, /Found Coreutils command directory:/)
    assert.doesNotMatch(error.message, /Coreutils path is incomplete/)
    return true
  })
})

test('shim validates its content even with a matching stamp and cleans staging files', (t) => {
  const f = runtimeFixture(t)
  const source = join(f.root, 'find.exe')
  const directory = join(f.root, 'shim')
  writeFileSync(source, 'correct')
  assert.equal(ensureGnuFindShim(source, directory), directory)
  writeFileSync(join(directory, 'find.exe'), 'tampered')
  assert.equal(ensureGnuFindShim(source, directory), directory)
  assert.equal(readFileSync(join(directory, 'find.exe'), 'utf8'), 'correct')
  assert.deepEqual(readdirSync(directory).sort(), ['find.exe', 'find.json'])
  assert.equal(ensureGnuFindShim(join(f.root, 'missing.exe'), directory), null)
})

test('touching an unchanged GNU source reuses the existing executable without replacing it', (t) => {
  const f = runtimeFixture(t)
  const source = join(f.root, 'find.exe')
  const directory = join(f.root, 'shim')
  writeFileSync(source, 'same-content')
  assert.equal(ensureGnuFindShim(source, directory), directory)
  const stamp = readFileSync(join(directory, 'find.json'), 'utf8')
  const changedTime = new Date('2026-12-01T00:00:00Z')
  utimesSync(source, changedTime, changedTime)
  assert.equal(ensureGnuFindShim(source, directory), directory)
  assert.equal(readFileSync(join(directory, 'find.json'), 'utf8'), stamp, 'reuse should not require a metadata-only republish')
})

test('default shims are isolated by source and content, including equal size and timestamp updates', (t) => {
  const f = runtimeFixture(t)
  const first = join(f.root, 'first.exe')
  const second = join(f.root, 'second.exe')
  const shims = new Set()
  t.after(() => { for (const directory of shims) rmSync(directory, { recursive: true, force: true }) })
  const timestamp = new Date('2026-01-01T00:00:00Z')
  const copy = (source) => {
    const directory = ensureGnuFindShim(source)
    assert.ok(directory)
    shims.add(directory)
    return directory
  }
  writeFileSync(first, 'one')
  writeFileSync(second, 'one')
  utimesSync(first, timestamp, timestamp)
  const old = copy(first)
  assert.notEqual(copy(second), old)
  writeFileSync(first, 'two')
  utimesSync(first, timestamp, timestamp)
  const updated = copy(first)
  assert.notEqual(updated, old)
  assert.equal(readFileSync(join(old, 'find.exe'), 'utf8'), 'one')
  assert.equal(readFileSync(join(updated, 'find.exe'), 'utf8'), 'two')
})

test('runtime environment replaces case variants of its markers without mutating caller input', () => {
  const runtime = { coreutilsBinPath: 'tools', bashDirectory: 'bash' }
  const input = { PATH: '', Path: 'ignored', dsh_coreutils_bash: '0', Dsh_Coreutils_Bin: 'wrong' }
  const env = runtimeEnvironment(runtime, input)
  assert.equal(env.PATH, ['tools', 'bash'].join(delimiter))
  assert.equal(env.DSH_COREUTILS_BASH, '1')
  assert.equal(env.DSH_COREUTILS_BIN, 'tools')
  assert.deepEqual(Object.keys(env).sort(), ['DSH_COREUTILS_BASH', 'DSH_COREUTILS_BIN', 'PATH'])
  assert.equal(input.dsh_coreutils_bash, '0')
})
