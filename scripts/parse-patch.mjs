import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import semver from 'semver'
import { parseDocument } from 'yaml'

const upstream = '@deepseek-ai/dsh-web-app'
const defaultVersion = '0.4.0-alpha.1'
// 0.4.0-alpha.1 adds progress-updates, removes the workflow rows, and promotes the
// delegation tools to direct preset rows. The installation range is wider than
// this tested baseline: another release requires --upstream for a real structural
// comparison, never just relabelling the pinned fixture with --version.
const supportedRange = '^0.4.0-alpha.1'
// SHA-256 of canonical non-shell declarations from the official Web app.
// This is the audited 0.4.0-alpha.1 baseline.
// Pass --upstream <package-dir> to compare directly against an unpacked release.
const reference = {
  standard: '9ebcab53bd6e4677ac6154477583d9af03f01df449e319b01aac1107d710141e',
  ptc: '943669e8e90d43e69b72686abae7331251c11253e7cb08830c2ffb230d1d6f9b',
  minimal: 'fdd63476828a4e6ae067196d03f1f98b82b423bf5329f5e57f218cd1e5c1b2a4',
  cordis: '5fcb45b48d45a6a4e2af4e0f86efb25714d4c7b85290aa57ea40da3513adddbf',
}

function readPatch(file) {
  const doc = parseDocument(readFileSync(file, 'utf8'), {
    customTags: [{ tag: 'tag:yaml.org,2002:js', resolve: expr }],
  })
  const problems = [...doc.errors, ...doc.warnings]
  assert.equal(problems.length, 0, `${file}: ${problems.map(error => error.message).join('\n')}`)
  const value = doc.toJS()
  assert.ok(Array.isArray(value), `${file} must contain a YAML entry list`)
  return value
}

function expr(source) {
  // Represent the Loader tag as data. Never evaluate expressions in the checker.
  return { __jsExpr: source }
}

const execShellIds = ['tool-bash', 'tool-pwsh', 'pwsh-shell', 'coreutils-bash-shell']
const terminalIds = ['terminal-bash', 'terminal-pwsh', 'coreutils-terminal', 'pwsh-terminal', 'persistent-bash', 'persistent-pwsh']

// Preserve the native file-tool names, switches and presentation owners. These
// diagnostics supplement (never replace or normalize) the complete baseline check.
function assertNativeFileRows(id, plugins) {
  const fileIds = ['tool-fs', 'tool-fs-search', 'present']
  const fileNames = ['@deepseek-ai/dsh-tool-fs', '@deepseek-ai/dsh-tool-fs-search', '@deepseek-ai/dsh-tool-present']
  const actual = plugins.filter(plugin => fileIds.includes(plugin.id) || fileNames.includes(plugin.name))
  const expected = id === 'minimal' ? [
    { id: 'tool-fs', name: '@deepseek-ai/dsh-tool-fs', config: { read: false, readImage: true, write: false, edit: false } },
  ] : [
    { id: 'tool-fs', name: '@deepseek-ai/dsh-tool-fs' },
    { id: 'tool-fs-search', name: '@deepseek-ai/dsh-tool-fs-search', config: { sampleOverCapGlobResults: false } },
    { id: 'present', name: '@deepseek-ai/dsh-tool-present' },
  ]
  assert.deepEqual(actual, expected,
    `${id}: native file-tool rows differ from the official contract; preserve names, switches, order and unique registrations`)
}

function nonShell(row) {
  const result = structuredClone(row)
  if (row.config.id === 'minimal') {
    const group = result.config.plugins.find(plugin => plugin.id === 'persistent-shell')
    assert.ok(group, 'minimal: missing the persistent-shell group')
    group.config = group.config.filter(plugin => !terminalIds.includes(plugin.id))
  } else {
    result.config.plugins = result.config.plugins.filter(plugin => !execShellIds.includes(plugin.id))
  }
  return result
}

function withoutDescription(row) {
  const copy = structuredClone(row)
  delete copy.config.description
  return copy
}

// These are the 0.4.0-alpha.1 shell rows that the local overrides replace. Check
// them before stripping so an upstream rename/removal/new default cannot silently
// pass merely because the old id is in an ignore list.
function assertUpstreamShellRows(id, plugins) {
  const win32Only = expr("process.platform === 'win32'")
  const nonWin32Only = expr("process.platform !== 'win32'")
  if (id === 'minimal') {
    const group = plugins.find(plugin => plugin.id === 'persistent-shell')
    assert.ok(group, `${id}: 0.4.0-alpha.1 upstream is missing the persistent-shell group`)
    const { config, ...meta } = group
    assert.deepEqual(meta, {
      id: 'persistent-shell', name: 'cordis:group', group: true, isolate: { terminals: true },
    }, `${id}: 0.4.0-alpha.1 upstream terminal group changed; re-audit the overrides before updating the baseline`)
    assert.deepEqual(config.map(plugin => plugin.id),
      ['pty', 'terminal-bash', 'persistent-bash', 'terminal-pwsh', 'persistent-pwsh'],
      `${id}: 0.4.0-alpha.1 upstream persistent terminal rows changed; re-audit the overrides before updating the baseline`)
    const [pty, bashTerminal, persistentBash, pwshTerminal, persistentPwsh] = config
    assert.deepEqual(pty, { id: 'pty', name: '@deepseek-ai/dsh-terminal' })
    assert.deepEqual(bashTerminal, {
      id: 'terminal-bash', name: '@deepseek-ai/dsh-terminal-bash', disabled: win32Only,
      config: { timeoutMs: 300000 },
    }, `${id}: 0.4.0-alpha.1 upstream Bash terminal changed`)
    assert.deepEqual(pwshTerminal, {
      id: 'terminal-pwsh', name: '@deepseek-ai/dsh-terminal-bash', disabled: nonWin32Only,
      config: { shellDialect: 'pwsh', timeoutMs: 300000 },
    }, `${id}: 0.4.0-alpha.1 upstream pwsh terminal changed`)
    for (const [label, tool, disabled] of [
      ['bash', persistentBash, win32Only],
      ['pwsh', persistentPwsh, nonWin32Only],
    ]) {
      assert.ok(typeof tool.config.description === 'string' && tool.config.description.length > 0,
        `${id}: 0.4.0-alpha.1 upstream persistent ${label} description is missing`)
      assert.deepEqual(withoutDescription(tool), {
        id: `persistent-${label}`,
        name: `@deepseek-ai/dsh-tool-${label}-persistent`,
        disabled,
        config: { timeoutMs: 300000 },
      }, `${id}: 0.4.0-alpha.1 upstream persistent ${label} tool changed`)
    }
    return
  }
  assert.deepEqual(plugins.filter(plugin => execShellIds.includes(plugin.id)), [
    { id: 'tool-bash', name: '@deepseek-ai/dsh-tool-bash', disabled: win32Only },
    { id: 'tool-pwsh', name: '@deepseek-ai/dsh-tool-pwsh', disabled: nonWin32Only },
  ], `${id}: 0.4.0-alpha.1 upstream one-shot shell rows changed; re-audit the overrides before updating the baseline`)
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical)
  if (value === null || typeof value !== 'object') return value
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]))
}

function digest(value) {
  return createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex')
}

const patchPath = new URL('../cordis.patch.yml', import.meta.url)
const { positionals: [file = patchPath, ...extra], values: { upstream: upstreamDir, version: versionFlag } } = parseArgs({
  options: { upstream: { type: 'string' }, version: { type: 'string' } },
  allowPositionals: true,
})
assert.equal(extra.length, 0,
  'Usage: node scripts/parse-patch.mjs [patch-file] [--upstream <web-app package directory>] [--version <version>]')
let version = versionFlag ?? defaultVersion
if (upstreamDir !== undefined) {
  const manifest = JSON.parse(readFileSync(join(upstreamDir, 'package.json'), 'utf8'))
  assert.equal(manifest.name, upstream, `Expected an unpacked ${upstream} package, got ${manifest.name}`)
  if (versionFlag !== undefined) {
    assert.equal(manifest.version, versionFlag, `Expected ${upstream}@${versionFlag}, got ${manifest.version}`)
  } else {
    version = manifest.version
  }
}
assert.ok(semver.satisfies(version, supportedRange),
  `Unsupported ${upstream} version ${version}; supported range: ${supportedRange}`)
assert.ok(upstreamDir !== undefined || version === defaultVersion,
  `${upstream}@${version} has no pinned baseline; pass --upstream to compare the actual package. The tested baseline is ${defaultVersion}`)

const rows = readPatch(file)
assert.deepEqual(rows.map(row => row.id), [
  'pwsh-sandbox', 'optional-persistent-terminals', ...Object.keys(reference).map(id => `preset-${id}`),
])
assert.deepEqual(rows[0], { id: 'pwsh-sandbox', name: '@deepseek-ai/dsh-pwsh-sandbox', disabled: false },
  'The root PowerShell executor serves permission-presets')
const terminalConfig = { backendType: 'coreutils-bash', shellDialect: 'bash' }
assert.deepEqual(rows[1], {
  id: 'optional-persistent-terminals',
  insert: [{ id: 'coreutils-terminal-global', name: 'dsh-coreutils-bash/terminal', config: { ...terminalConfig, timeoutMs: 30000 } }],
})

const executorConfig = {
  cwd: expr('process.cwd()'), timeoutMs: 120000, maxTimeoutMs: 600000,
  maxOutputBytes: 64000, maxSpillBytes: 67108864, graceMs: 3000,
}
for (const row of rows.slice(2)) {
  const id = row.id.slice('preset-'.length)
  const plugins = row.config.plugins
  assertNativeFileRows(id, plugins)
  if (id === 'minimal') {
    const group = plugins.find(plugin => plugin.id === 'persistent-shell')
    assert.ok(group, 'minimal: missing the persistent-shell group')
    const { config: terminalPlugins, ...groupMeta } = group
    assert.deepEqual(groupMeta, {
      id: 'persistent-shell', name: 'cordis:group', group: true, isolate: { terminals: true },
    }, 'minimal: both persistent shells must stay in a terminal-only isolated group')
    assert.deepEqual(terminalPlugins.map(plugin => plugin.id),
      ['pty', 'coreutils-terminal', 'pwsh-terminal', 'persistent-bash', 'persistent-pwsh'])
    const [pty, bash, pwsh, bashTool, pwshTool] = terminalPlugins
    assert.deepEqual(pty, { id: 'pty', name: '@deepseek-ai/dsh-terminal' },
      'minimal: both persistent tools must share one official terminal service')
    assert.deepEqual(bash, {
      id: 'coreutils-terminal', name: 'dsh-coreutils-bash/terminal', config: { ...terminalConfig, timeoutMs: 300000 },
    }, 'minimal: persistent Bash must use the Coreutils Bash terminal backend')
    assert.deepEqual(pwsh, {
      id: 'pwsh-terminal', name: '@deepseek-ai/dsh-terminal-bash',
      config: { backendType: 'coreutils-pwsh', shellDialect: 'pwsh', timeoutMs: 300000 },
    }, 'minimal: persistent pwsh must use the official pwsh-dialect terminal backend')
    for (const [label, tool] of [['bash', bashTool], ['pwsh', pwshTool]]) {
      const { description, ...config } = tool.config
      assert.ok(typeof description === 'string' && description.trim().length > 0,
        `minimal: persistent ${label} needs a non-empty description`)
      assert.deepEqual({ ...tool, config }, {
        id: `persistent-${label}`, name: `@deepseek-ai/dsh-tool-${label}-persistent`,
        config: { backendType: `coreutils-${label}`, timeoutMs: 300000 },
      }, `minimal: persistent ${label} must pair with its own backend without losing state between calls`)
    }
  } else {
    const shell = plugins.filter(plugin => execShellIds.includes(plugin.id))
    assert.deepEqual(shell, [
      {
        id: 'pwsh-shell', name: 'cordis:group', group: true, isolate: { shell: true },
        config: [
          { id: 'preset-pwsh-sandbox', name: '@deepseek-ai/dsh-pwsh-sandbox', config: executorConfig },
          { id: 'preset-tool-pwsh', name: '@deepseek-ai/dsh-tool-pwsh' },
        ],
      },
      {
        id: 'coreutils-bash-shell', name: 'cordis:group', group: true, isolate: { shell: true },
        config: [
          { id: 'coreutils-bash-sandbox', name: 'dsh-coreutils-bash/executor', config: executorConfig },
          { id: 'tool-bash', name: '@deepseek-ai/dsh-tool-bash' },
        ],
      },
    ], `${id}: both shell executors must stay in separate preset-local realms`)
  }

  const actual = nonShell(row)
  if (upstreamDir) {
    const upstreamPatch = readPatch(join(upstreamDir, 'presets', `${id}.patch.yml`))
    assert.equal(upstreamPatch.length, 1, `${id}: expected one upstream patch`)
    assert.deepEqual(Object.keys(upstreamPatch[0]), ['insert'], `${id}: expected one upstream insert`)
    assert.equal(upstreamPatch[0].insert.length, 1, `${id}: expected one upstream declaration`)
    assertUpstreamShellRows(id, upstreamPatch[0].insert[0].config.plugins)
    assertNativeFileRows(id, upstreamPatch[0].insert[0].config.plugins)
    const official = nonShell(upstreamPatch[0].insert[0])
    assert.deepEqual(actual, official, `${id}: non-shell preset settings differ from ${upstream}@${version}`)
    assert.equal(digest(official), reference[id], `${id}: upstream baseline digest is stale`)
  } else {
    assert.equal(digest(actual), reference[id],
      `${id}: non-shell settings drifted from ${upstream}@${version}; use --upstream for a detailed diff`)
  }
}

console.log(`Checked shell topology and all four presets against ${upstream}@${version}${upstreamDir ? ' (direct source comparison)' : ' (pinned 0.4.0-alpha.1 baseline)'}.`)
