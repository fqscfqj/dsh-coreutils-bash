import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { closeSync, copyFileSync, mkdirSync, mkdtempSync, openSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// Only the audited release is simulated. Add a version here only after checking
// its executor/terminal seams, peer manifests, and framework pins.
const AUDITED = '0.4.0-alpha.1'
const supported = [AUDITED]
const args = process.argv.slice(2)
if (args.length === 1 && args[0] === '--help') {
  console.log(`Usage: node scripts/test-matrix.mjs [--version ${supported.join('|')}]`)
  process.exit(0)
}
if (args.length !== 0 && (args.length !== 2 || args[0] !== '--version' || !supported.includes(args[1]))) {
  throw new Error(`Expected no arguments or --version followed by one of: ${supported.join(', ')}`)
}

const versions = args.length === 0 ? supported : [args[1]]
const source = fileURLToPath(new URL('../', import.meta.url))
const prefix = 'dsh-coreutils-matrix-'
const tempParent = realpathSync(tmpdir())
const root = realpathSync(mkdtempSync(join(tempParent, prefix)))

function manifest() {
  const framework = {
    '@deepseek-ai/cordis': '4.2.2-alpha.3',
    '@deepseek-ai/schemastery': '3.20.2-alpha.3',
    '@deepseek-ai/cosmokit': '1.10.2-alpha.3',
    ...Object.fromEntries(['group', 'include', 'loader'].map((name) => [
      `@deepseek-ai/cordis-plugin-${name}`, '1.2.2-alpha.3'
    ]))
  }
  const packages = ['bash-sandbox', 'pwsh-sandbox', 'terminal-bash', 'tool-pwsh', 'tool-pwsh-persistent']
  return {
    name: 'dsh-coreutils-matrix-0-4-0-alpha-1',
    version: '1.0.0',
    private: true,
    type: 'module',
    dependencies: {
      ...framework,
      ...Object.fromEntries(packages.map((name) => [`@deepseek-ai/dsh-${name}`, AUDITED]))
    },
    // Pin the alpha framework closure, including transitive/optional peers, to
    // the same versions shipped by the audited DSH release.
    overrides: framework
  }
}

function run(command, argv, cwd, log) {
  const fd = openSync(log, 'w')
  let result
  try {
    result = spawnSync(command, argv, {
      cwd, stdio: ['ignore', fd, fd], windowsHide: true, timeout: 300000
    })
  } finally {
    closeSync(fd)
  }
  if (result.error || result.status !== 0) {
    throw new Error(`Command failed (${result.status ?? result.signal ?? 'spawn error'}); log: ${log}`, {
      cause: result.error
    })
  }
}

function install(cwd, log) {
  const argv = ['install', '--ignore-scripts', '--no-audit', '--no-fund', '--loglevel=error']
  if (process.env.npm_execpath) {
    run(process.execPath, [process.env.npm_execpath, ...argv], cwd, log)
  } else if (process.platform === 'win32') {
    // cmd.exe is necessary for npm.cmd; every argument here is a fixed literal.
    run(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `npm.cmd ${argv.join(' ')}`], cwd, log)
  } else {
    run('npm', argv, cwd, log)
  }
}

function verifyLock(cwd, expected) {
  const lock = JSON.parse(readFileSync(join(cwd, 'package-lock.json'), 'utf8'))
  const dsh = Object.entries(lock.packages).filter(([path]) => /(?:^|\/)node_modules\/@deepseek-ai\/dsh(?:-|$)/.test(path))
  assert.ok(dsh.length > 0, 'lockfile contains no DSH packages')
  for (const [path, entry] of dsh) assert.equal(entry.version, expected, `mixed DSH dependency: ${path}`)
  const dependencies = manifest().dependencies
  for (const [name, version] of Object.entries(dependencies)) {
    assert.equal(lock.packages[`node_modules/${name}`]?.version, version, `unexpected dependency: ${name}`)
    if (name.startsWith('@deepseek-ai/dsh-')) continue
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const entries = Object.entries(lock.packages)
      .filter(([path]) => new RegExp(`(?:^|/)node_modules/${escaped}$`).test(path))
    assert.ok(entries.length > 0, `lockfile contains no ${name}`)
    for (const [path, entry] of entries) assert.equal(entry.version, version, `mixed framework dependency: ${path}`)
  }
  return dsh.length
}

function cleanup() {
  const target = resolve(root)
  assert.equal(dirname(target), tempParent, 'cleanup target is outside the temporary parent')
  assert.ok(basename(target).startsWith(prefix), 'cleanup target has an unexpected name')
  assert.equal(realpathSync(target), root, 'cleanup target was replaced or redirected')
  rmSync(target, { recursive: true, force: true })
}

try {
  console.log(`Matrix workspace: ${root}`)
  for (const version of versions) {
    const cwd = root
    mkdirSync(join(cwd, 'scripts'), { recursive: true })
    for (const file of ['executor.js', 'terminal.js', 'resolve.js', 'scripts/test-executor.mjs']) {
      copyFileSync(join(source, file), join(cwd, file))
    }
    writeFileSync(join(cwd, 'package.json'), JSON.stringify(manifest(), null, 2) + '\n')
    install(cwd, join(cwd, 'install.log'))
    const count = verifyLock(cwd, AUDITED)
    const log = join(cwd, 'test.log')
    run(process.execPath, ['--test', '--test-reporter=tap', 'scripts/test-executor.mjs'], cwd, log)
    const output = readFileSync(log, 'utf8')
    for (const [field, expected] of Object.entries({ tests: 27, pass: 27, fail: 0, cancelled: 0, skipped: 0 })) {
      assert.match(output, new RegExp(`^# ${field} ${expected}$`, 'm'), `unexpected ${field}; log: ${log}`)
    }
    console.log(`${version}: 27/27 passed; ${count} DSH dependencies, all ${version}`)
  }
  cleanup()
  console.log(`Matrix passed (${AUDITED}, ${versions.length * 27} tests); temporary workspace removed`)
} catch (error) {
  console.error(error)
  console.error(`Matrix failed; workspace and logs retained: ${root}`)
  process.exitCode = 1
}
