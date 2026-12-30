import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'

const scriptsDir = dirname(fileURLToPath(import.meta.url))
const validator = join(scriptsDir, 'parse-patch.mjs')
const projectPatch = join(scriptsDir, '..', 'cordis.patch.yml')
const upstreamName = '@deepseek-ai/dsh-web-app'
const baselineVersion = '0.4.1-alpha.1'

// Verbatim official 0.4.1-alpha.1 presets, embedded with gzip/base64 so this test is
// self-contained in the published scripts/*.mjs. The SHA-256 values below anchor
// the snapshots to the audited installed release.
const officialGzip = {
  standard: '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',
  ptc: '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',
  minimal: 'H4sIAAAAAAAACtVXTW/bRhC9+1e8JEXVFqbsJM2FRYAGaQ4t4tRIUrgFevCIOxKnXu4SO0PJAvrji6Wo2Japwk6RNuVJ3Pl8j/OxeoQXCw6GNrGyoZEgDfkSMTDOv3fMrTJfFCRHTuuCsm6x0T2H48pTIpMYIEE5GbuDR6C5cYLVjBXP0JJV9RSvnJhCackO8xSbXn7GM7ATiwlxySmJY1gtihRXEz14hPMqhrkspq3vFhL0HLM15JqDNsW5eB6CHBRDGuUBABQQVw7AigFYLwACNVxi8rf4JoPuJoVyeEPv9KY3ICbHqcS3Hw5oSeJpJl5sXaIW5zh8EA5orlx+yJWTxkDXzvenOuhObijv5jrESzyXyxK/xQ6UGISafTvvPDTObZWPOCwkMCeQqqhRsOmOkyo2rWfjEpY63hFKqHzn+G0XTBp+GYPxpZWYk1e+hdJi9MVc74Ry0L0LysTkbofcSn5saDGe+ypJRjVmmGtzH4rMB1W59keAVDE50XKRYtfeEPcnI2mIRk/Gu5iugozYjNOwm10xI5VqR2k/4buGk33uGwpuq30f79ftJqMdIGq5C7Vm7z8ht8apkUBe70lta+s7493GGGdxK81M1/f22VvtOgacKM08uxIPHvyheUJWrDptPdk8pgbPnz/HZCXh6ZPbtuOwe7Kk4djZiZZ4epyfcWquvt79IOUuzxbFlYfPBVkfmbVK0m768M9iRAN424VtWygkgJAB4XYVb59vcFZzXpzLeCFhsVl8mYnDfrVVeYgGU8R5//5wcP4QLSVqOO9YF1nx5uf3CMwOFjFj/HryumCtqGW3O8K3cd+wrWK6AFWZQDhuOScdQx/ISC/AYSkphoaDTXGaeM5p4LBL7NBISjHpUZvipbBilZFYzevNftksP8/7EnhnZAzRawUDqlJU3VKIirxX5F9OtOpUJQbFSqzuk+yU0z7v72O+BrRcGSiTZVJ1nhK8BEaisODMKSHfHA7B08W0FykeHxdPnh3C0hoTZYci4PHx4ZNnLY5asvrI4pHVfJTtJvuCn3omzRREcVf1YDUZGlrnonVdlVfwktMantKCQU3sguWkYmdtd2v17vhOXYCPYQEv+TZ1vegyNTOqLvIoDG4AN1HP3OLxMb6cICaoUcrUKKclp9tmu+F3hlW7+veG1YOPaum+534Q8lxZidF8P2Ki3Q93nmjZ4h9NtI+D/+km2mlccXqX2f0s51q+37oYJoaalrwdbxb7OBKMU2DDUugqp/9mQv2ijEAmS8aZBBdXmv/B1IqvXpa/T6fTr3u3X3BYlm9enLzCkpLkQtHvNpmLXvsUhwjR+mXzf5pJ7/IQKn6Ks7GR1JO40TgdeuLgLwlrdJmpDgAA',
}

const officialSha256 = {
  standard: 'f5e0924098716d3734353116584e615d0f2669012c90173c6b3edf025a19cc97',
  ptc: '948fa9f1932f348c6b640f8fdba4c2d6f2e10f30b042a405ebdbf6ff33906edf',
  minimal: '7479cef6c98f8fcdae9aec8ed21f93f07edcb1429de6df00a3f026ce98534734',
}

const official = Object.fromEntries(Object.entries(officialGzip).map(([id, compressed]) => {
  const bytes = gunzipSync(Buffer.from(compressed, 'base64'))
  assert.equal(createHash('sha256').update(bytes).digest('hex'), officialSha256[id],
    `Embedded official ${baselineVersion} ${id} fixture is corrupt`)
  return [id, bytes.toString('utf8')]
}))

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function replaceOnce(text, search, replacement) {
  assert.equal(text.split(search).length, 2, `Fixture mutation target must occur exactly once: ${search}`)
  return text.replace(search, replacement)
}

function indentOf(line) {
  return line.length - line.trimStart().length
}

function findRow(text, rowId) {
  const lines = text.split('\n')
  const start = lines.findIndex(line => new RegExp(`^\\s*- id: ${escapeRegex(rowId)}\\s*$`).test(line))
  assert.ok(start >= 0, `Missing row ${rowId}`)
  const indent = indentOf(lines[start])
  let end = lines.length
  for (let index = start + 1; index < lines.length; index++) {
    const line = lines[index]
    if (line.trim() === '') continue
    if (indentOf(line) <= indent) { end = index; break }
  }
  return { lines, start, end, indent }
}

function removeRow(text, rowId) {
  const { lines, start, end } = findRow(text, rowId)
  lines.splice(start, end - start)
  return lines.join('\n')
}

function renameRow(text, rowId, from, to) {
  const { lines, start, end } = findRow(text, rowId)
  const index = lines.findIndex((line, position) => position >= start && position < end && line.includes(from))
  assert.ok(index >= 0, `Row ${rowId} does not contain ${from}`)
  lines[index] = lines[index].replace(from, to)
  return lines.join('\n')
}

function setRowValue(text, rowId, key, value) {
  const { lines, start, end, indent } = findRow(text, rowId)
  const keyIndex = lines.findIndex((line, position) => position >= start && position < end
    && new RegExp(`^\\s*${escapeRegex(key)}: `).test(line))
  if (keyIndex >= 0) {
    lines[keyIndex] = lines[keyIndex].replace(new RegExp(`${escapeRegex(key)}: .*$`), `${key}: ${value}`)
    return lines.join('\n')
  }
  const nameIndex = lines.findIndex((line, position) => position > start && position < end && /^\s*name: /.test(line))
  assert.ok(nameIndex >= 0, `Row ${rowId} has no name line`)
  const pad = ' '.repeat(indent + 2)
  lines.splice(nameIndex + 1, 0, `${pad}config:`, `${pad}  ${key}: ${value}`)
  return lines.join('\n')
}

function tempDir(t, prefix) {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

function makeUpstream(t, { version = baselineVersion, name = upstreamName, presets = {} } = {}) {
  const dir = tempDir(t, 'dsh-patch-check-upstream-')
  mkdirSync(join(dir, 'presets'), { recursive: true })
  writeFileSync(join(dir, 'package.json'), `${JSON.stringify({ name, version }, null, 2)}\n`)
  for (const [id, text] of Object.entries({ ...official, ...presets })) {
    writeFileSync(join(dir, 'presets', `${id}.patch.yml`), text)
  }
  return dir
}

function makeProjectPatch(t, mutate) {
  const original = readFileSync(projectPatch, 'utf8').replaceAll('\r\n', '\n')
  const mutated = mutate(original)
  assert.notEqual(mutated, original, 'Expected the project-patch mutation to change the YAML')
  const file = join(tempDir(t, 'dsh-patch-check-project-'), 'cordis.patch.yml')
  writeFileSync(file, mutated)
  return file
}

function mutatePreset(text, id, mutate) {
  const start = text.indexOf(`- id: preset-${id}\n`)
  assert.ok(start >= 0, `Missing preset ${id}`)
  const next = text.indexOf('\n- id: preset-', start + 1)
  const end = next < 0 ? text.length : next
  const original = text.slice(start, end)
  return text.slice(0, start) + mutate(original) + text.slice(end)
}

function run(args) {
  return spawnSync(process.execPath, [validator, ...args], {
    cwd: dirname(scriptsDir),
    encoding: 'utf8',
    maxBuffer: 1024 * 1024,
    timeout: 15000,
  })
}

function assertAccepted(result, version, mode = 'direct source comparison') {
  assert.equal(result.error, undefined, result.error?.message)
  assert.equal(result.signal, null, `Checker was terminated: ${result.stderr}`)
  assert.equal(result.status, 0, `Checker rejected a valid fixture:\n${result.stderr}\n${result.stdout}`)
  assert.ok(result.stdout.includes(`Checked shell topology and all three presets against ${upstreamName}@${version} (${mode})`),
    `Unexpected checker confirmation: ${result.stdout}`)
}

function assertRejected(result, pattern) {
  assert.equal(result.error, undefined, result.error?.message)
  assert.equal(result.signal, null, `Checker was terminated instead of reporting a validation error: ${result.stderr}`)
  assert.notEqual(result.status, 0, `Checker accepted an invalid fixture:\n${result.stdout}`)
  assert.match(result.stderr, pattern)
}

test(`accepts the complete official ${baselineVersion} fixture and derives its manifest version`, (t) => {
  const dir = makeUpstream(t)
  assertAccepted(run(['--upstream', dir]), baselineVersion)
  assertAccepted(run(['--upstream', dir, '--version', baselineVersion]), baselineVersion)
})

test(`accepts the project patch against the pinned ${baselineVersion} baseline`, () => {
  assertAccepted(run([]), baselineVersion, `pinned ${baselineVersion} baseline`)
})

for (const [key, from, to] of [
  ['read', 'false', 'true'], ['readImage', 'true', 'false'],
  ['write', 'false', 'true'], ['edit', 'false', 'true'],
]) {
  test(`rejects changing minimal's native ${key} switch`, (t) => {
    const file = makeProjectPatch(t, text => mutatePreset(text, 'minimal', preset =>
      setRowValue(preset, 'tool-fs', key, to)))
    assertRejected(run([file]), /minimal: native file-tool rows differ from the official contract/)
  })
}

for (const rowId of ['tool-fs-search', 'present']) {
  test(`rejects adding ${rowId} to native minimal`, (t) => {
    const file = makeProjectPatch(t, text => mutatePreset(text, 'minimal', preset =>
      preset.replace('      - id: compaction\n',
        `      - id: ${rowId}\n        name: '@deepseek-ai/dsh-tool-${rowId === 'present' ? 'present' : 'fs-search'}'\n      - id: compaction\n`)))
    assertRejected(run([file]), /minimal: native file-tool rows differ from the official contract/)
  })
}

for (const id of ['standard', 'ptc']) {
  const mutations = [
    ['replace read provider', preset => renameRow(preset, 'tool-fs', '@deepseek-ai/dsh-tool-fs', '@example/custom-files')],
    ['disable native read', preset => setRowValue(preset, 'tool-fs', 'read', 'false')],
    ['change native search configuration', preset => setRowValue(preset, 'tool-fs-search', 'sampleOverCapGlobResults', 'true')],
    ['remove native search', preset => removeRow(preset, 'tool-fs-search')],
    ['remove native present', preset => removeRow(preset, 'present')],
  ]
  for (const [label, mutate] of mutations) {
    test(`rejects ${id}: ${label}`, (t) => {
      const file = makeProjectPatch(t, text => mutatePreset(text, id, mutate))
      assertRejected(run([file]), new RegExp(`${id}: native file-tool rows differ from the official contract`))
    })
  }

  test(`rejects ${id}: dropping the native Computer use row`, (t) => {
    const file = makeProjectPatch(t, text => mutatePreset(text, id, preset => removeRow(preset, 'tool-cua')))
    assertRejected(run([file]), new RegExp(`${id}: the native Computer use row differs from the official contract`))
  })

  test(`rejects ${id}: changing the Computer use exposure`, (t) => {
    const file = makeProjectPatch(t, text => mutatePreset(text, id, preset =>
      setRowValue(preset, 'tool-cua', 'exposedTool', id === 'ptc' ? 'cua_run_code' : 'cua')))
    assertRejected(run([file]), new RegExp(`${id}: the native Computer use row differs from the official contract`))
  })

  test(`rejects ${id}: dropping the Bash availability guidance`, (t) => {
    const file = makeProjectPatch(t, text => mutatePreset(text, id, preset =>
      removeRow(preset, 'coreutils-bash-guidance')))
    assertRejected(run([file]), new RegExp(`${id}: both shell executors must stay in separate preset-local realms`))
  })

  test(`rejects ${id}: guidance that claims a capability the preset does not mount`, (t) => {
    const file = makeProjectPatch(t, text => mutatePreset(text, id, preset =>
      setRowValue(preset, 'coreutils-bash-guidance', 'persistent', 'true')))
    assertRejected(run([file]), new RegExp(`${id}: both shell executors must stay in separate preset-local realms`))
  })
}

test('rejects a project preset order that no longer matches the official release', (t) => {
  const file = makeProjectPatch(t, text => mutatePreset(text, 'standard', preset =>
    replaceOnce(preset, '    order: 3', '    order: 1')))
  assertRejected(run([file]), /standard: preset order must match the official release/)
})

test('rejects a project preset that loses its official availability', (t) => {
  const file = makeProjectPatch(t, text => mutatePreset(text, 'minimal', preset =>
    replaceOnce(preset, '    availability: hidden\n', '')))
  assertRejected(run([file]), /minimal: preset availability must match the official release/)
})

test('rejects upstream file-tool drift without changing the official baseline', (t) => {
  const minimal = setRowValue(official.minimal, 'tool-fs', 'read', 'true')
  const standard = renameRow(official.standard, 'tool-fs', '@deepseek-ai/dsh-tool-fs', '@example/custom-files')
  assertRejected(run(['--upstream', makeUpstream(t, { presets: { minimal } })]),
    /minimal: native file-tool rows differ from the official contract/)
  assertRejected(run(['--upstream', makeUpstream(t, { presets: { standard } })]),
    /standard: native file-tool rows differ from the official contract/)
})

test('rejects dropping progress-updates from the project standard preset', (t) => {
  const file = makeProjectPatch(t, text => mutatePreset(text, 'standard', preset =>
    removeRow(preset, 'progress-updates')))
  assertRejected(run([file]),
    /standard: non-shell settings drifted from @deepseek-ai\/dsh-web-app@0\.4\.1-alpha\.1/)
})

test('rejects upstream drift in the progress-updates row', (t) => {
  const standard = renameRow(official.standard, 'progress-updates', '@deepseek-ai/dsh-progress-updates', '@example/replacement-progress')
  assertRejected(run(['--upstream', makeUpstream(t, { presets: { standard } })]),
    /standard: non-shell preset settings differ from @deepseek-ai\/dsh-web-app@0\.4\.1-alpha\.1/)
})

test(`accepts audited ${baselineVersion} and reports its manifest version`, (t) => {
  const dir = makeUpstream(t)
  assertAccepted(run(['--upstream', dir]), baselineVersion)
  assertAccepted(run(['--version', baselineVersion]), baselineVersion, `pinned ${baselineVersion} baseline`)
})

test('accepts in-range manifests when their actual preset structure matches', (t) => {
  // Relabelled fixtures exercise range handling, not real future-release audits.
  for (const version of ['0.4.1-alpha.2', '0.4.1-rc.1', '0.4.1', '0.4.2', '0.4.99']) {
    const dir = makeUpstream(t, { version })
    assertAccepted(run(['--upstream', dir]), version)
    assertAccepted(run(['--upstream', dir, '--version', version]), version)
    assertRejected(run(['--version', version]), /has no pinned baseline; pass --upstream/)
  }
})

test('rejects out-of-range versions even when every baseline file is present', (t) => {
  for (const version of ['0.3.0-rc.1', '0.4.0-alpha.1', '0.4.0', '0.4.1-alpha.0', '0.5.0-alpha.1', '0.5.0', '9.9.9', 'not-a-version']) {
    const dir = makeUpstream(t, { version })
    const pattern = new RegExp(`Unsupported ${escapeRegex(upstreamName)} version ${escapeRegex(version)}; supported range: `)
    assertRejected(run(['--upstream', dir]), pattern)
    assertRejected(run(['--upstream', dir, '--version', version]), pattern)
  }
  assertRejected(run(['--version', '0.4.0-alpha.1']), /Unsupported @deepseek-ai\/dsh-web-app version 0\.4\.0-alpha\.1/)
})

test('rejects in-range upstream drift rather than trusting the version range', (t) => {
  const standard = renameRow(official.standard, 'progress-updates', '@deepseek-ai/dsh-progress-updates', '@example/changed-progress')
  const dir = makeUpstream(t, { version: '0.4.1', presets: { standard } })
  assertRejected(run(['--upstream', dir]), /standard: non-shell preset settings differ from @deepseek-ai\/dsh-web-app@0\.4\.1/)
})

test('rejects a missing upstream one-shot shell row instead of filtering the id away', (t) => {
  const standard = removeRow(official.standard, 'tool-bash')
  assertRejected(run(['--upstream', makeUpstream(t, { presets: { standard } })]),
    /standard: 0\.4\.1-alpha\.1 upstream one-shot shell rows changed; re-audit the overrides/)
})

test('rejects an upstream one-shot shell package replacement', (t) => {
  const standard = renameRow(official.standard, 'tool-pwsh', '@deepseek-ai/dsh-tool-pwsh', '@example/replacement-pwsh')
  assertRejected(run(['--upstream', makeUpstream(t, { presets: { standard } })]),
    /standard: 0\.4\.1-alpha\.1 upstream one-shot shell rows changed; re-audit the overrides/)
})

test('rejects an upstream persistent tool package replacement', (t) => {
  const minimal = renameRow(official.minimal, 'persistent-bash', '@deepseek-ai/dsh-tool-bash-persistent', '@example/replacement-bash')
  assertRejected(run(['--upstream', makeUpstream(t, { presets: { minimal } })]),
    /minimal: 0\.4\.1-alpha\.1 upstream persistent bash tool changed/)
})

test('rejects an upstream persistent terminal dialect change', (t) => {
  const minimal = setRowValue(official.minimal, 'terminal-pwsh', 'shellDialect', 'bash')
  assertRejected(run(['--upstream', makeUpstream(t, { presets: { minimal } })]),
    /minimal: 0\.4\.1-alpha\.1 upstream pwsh terminal changed/)
})

test('rejects weakened isolation in the upstream minimal terminal group', (t) => {
  const minimal = replaceOnce(official.minimal, 'terminals: true', 'terminals: false')
  assertRejected(run(['--upstream', makeUpstream(t, { presets: { minimal } })]),
    /minimal: 0\.4\.1-alpha\.1 upstream terminal group changed; re-audit the overrides/)
})

test('rejects weakened isolation in the project minimal terminal group', (t) => {
  const file = makeProjectPatch(t, text => replaceOnce(text, 'terminals: true', 'terminals: false'))
  assertRejected(run([file]), /minimal: both persistent shells must stay in a terminal-only isolated group/)
})

test('rejects replacing the single terminal service shared by the project minimal tools', (t) => {
  const file = makeProjectPatch(t, text => mutatePreset(text, 'minimal', preset =>
    renameRow(preset, 'pty', '@deepseek-ai/dsh-terminal', '@example/replacement-terminal')))
  assertRejected(run([file]), /minimal: both persistent tools must share one official terminal service/)
})

test('rejects registering the project pwsh persistent terminal under a non-pwsh backend name', (t) => {
  const file = makeProjectPatch(t, text => mutatePreset(text, 'minimal', preset =>
    setRowValue(preset, 'pwsh-terminal', 'backendType', 'coreutils-bash')))
  assertRejected(run([file]), /minimal: persistent pwsh must use the official pwsh-dialect terminal backend/)
})

test('rejects pairing the project persistent pwsh tool with the Bash terminal backend', (t) => {
  const file = makeProjectPatch(t, text => mutatePreset(text, 'minimal', preset =>
    setRowValue(preset, 'persistent-pwsh', 'backendType', 'coreutils-bash')))
  assertRejected(run([file]), /minimal: persistent pwsh must pair with its own backend without losing state between calls/)
})

test('rejects dropping the persistent Bash guidance from the project minimal preset', (t) => {
  const file = makeProjectPatch(t, text => mutatePreset(text, 'minimal', preset =>
    removeRow(preset, 'coreutils-bash-guidance')))
  assertRejected(run([file]), /minimal: the terminal group rows must stay in this order/)
})

test('rejects weakening a project one-shot shell realm', (t) => {
  // Replace only the first realm (standard's pwsh-shell); the other stays intact.
  const file = makeProjectPatch(t, text => text.replace('          shell: true', '          shell: false'))
  assertRejected(run([file]), /standard: both shell executors must stay in separate preset-local realms/)
})

test('rejects an upstream package with the wrong name or explicit version mismatch', (t) => {
  const wrongName = makeUpstream(t, { name: '@example/not-web-app' })
  assertRejected(run(['--upstream', wrongName]), /Expected an unpacked @deepseek-ai\/dsh-web-app package, got @example\/not-web-app/)
  const wrongVersion = makeUpstream(t)
  assertRejected(run(['--upstream', wrongVersion, '--version', '0.3.0-rc.3']),
    /Expected @deepseek-ai\/dsh-web-app@0\.3\.0-rc\.3, got 0\.4\.1-alpha\.1/)
})

test('reports extra positional arguments as a usage error', () => {
  assertRejected(run(['one', 'two']),
    /Usage: node scripts\/parse-patch\.mjs \[patch-file\] \[--upstream <web-app package directory>\] \[--version <version>\]/)
})

test('rejects unknown options and an upstream option without a value', () => {
  assertRejected(run(['--unknown-option']), /Unknown option '--unknown-option'/)
  assertRejected(run(['--upstream']), /--upstream/)
})
