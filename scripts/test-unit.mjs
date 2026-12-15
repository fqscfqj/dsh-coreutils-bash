import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { ensureGnuFindShim, environmentPath, prependRuntimePath, runtimeEnvironment, terminalShellArgs } from '../resolve.js'

test('environmentPath accepts Windows Path casing', () => {
  assert.equal(environmentPath({ Path: 'C:\\Windows\\System32', other: 'value' }), 'C:\\Windows\\System32')
  assert.equal(environmentPath({ PATH: 'first', Path: 'second' }), 'first')
  assert.equal(environmentPath({}), '')
})

test('runtimeEnvironment replaces every PATH spelling and prepends runtime tools', () => {
  const runtime = { coreutilsBinPath: 'C:\\coreutils\\bin', bashDirectory: 'C:\\Git\\usr\\bin' }
  const env = runtimeEnvironment(runtime, { Path: 'C:\\Windows\\System32', DSH_TEST: '1' })
  assert.equal(env.PATH, 'C:\\coreutils\\bin;C:\\Git\\usr\\bin;C:\\Windows\\System32')
  assert.equal(env.Path, undefined)
  assert.equal(env.DSH_TEST, '1')
  assert.equal(env.DSH_COREUTILS_BASH, '1')
  assert.equal(env.DSH_COREUTILS_BIN, runtime.coreutilsBinPath)
})

test('runtimeEnvironment keeps the caller PATH when no override is passed', () => {
  const runtime = { coreutilsBinPath: 'C:\\coreutils\\bin', bashDirectory: 'C:\\Git\\usr\\bin' }
  const env = runtimeEnvironment(runtime)
  assert.match(env.PATH, /^C:\\coreutils\\bin;C:\\Git\\usr\\bin;/i)
})

test('terminalShellArgs keeps explicit arguments and supplies safe defaults', () => {
  assert.deepEqual(terminalShellArgs({ shellArgs: ['--login', '-i'] }), ['--login', '-i'])
  assert.deepEqual(terminalShellArgs({ shellArgs: ['--login', 1, null] }), ['--login'])
  assert.deepEqual(terminalShellArgs({}), ['--noprofile', '--norc', '-i'])
})

test('prependRuntimePath removes duplicate entries case-insensitively on Windows', () => {
  const runtime = { coreutilsBinPath: 'C:\\Coreutils\\bin', bashDirectory: 'C:\\Git\\usr\\bin' }
  const result = prependRuntimePath(runtime, 'c:\\coreutils\\bin;C:\\Windows')
  assert.equal(result, 'C:\\Coreutils\\bin;C:\\Git\\usr\\bin;C:\\Windows')
})

test('prependRuntimePath shadows Coreutils find with the GNU shim directory', () => {
  const directory = mkdtempSync(join(tmpdir(), 'dsh-gnu-shim-test-'))
  try {
    writeFileSync(join(directory, 'find.exe'), 'stub')
    const runtime = { coreutilsBinPath: 'C:\\coreutils\\bin', bashDirectory: 'C:\\Git\\usr\\bin', gnuFindDirectory: directory }
    assert.equal(prependRuntimePath(runtime, 'C:\\Windows'), [directory, 'C:\\coreutils\\bin', 'C:\\Git\\usr\\bin', 'C:\\Windows'].join(';'))
    const missing = { coreutilsBinPath: 'C:\\coreutils\\bin', bashDirectory: 'C:\\Git\\usr\\bin', gnuFindDirectory: 'C:\\missing-gnu-find' }
    assert.equal(prependRuntimePath(missing, 'C:\\Windows'), 'C:\\coreutils\\bin;C:\\Git\\usr\\bin;C:\\Windows')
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
    assert.equal(env.PATH, [directory, 'C:\\coreutils\\bin', 'C:\\Git\\usr\\bin', 'C:\\Windows\\System32'].join(';'))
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
