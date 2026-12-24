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
const baselineVersion = '0.4.0-alpha.1'

// Verbatim official 0.4.0-alpha.1 presets, embedded with gzip/base64 so this test is
// self-contained in the published scripts/*.mjs. The SHA-256 values below anchor
// the snapshots to the audited installed release.
const officialGzip = {
  standard: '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',
  ptc: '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',
  minimal: 'H4sIAAAAAAACCtVXXW/cRBR9z684aRAGFG/Slr4YVaIqfQCRErVFBYmH3PXcXV8ynrHmXu8mEj8ejdfbpIm3JEVA8dPacz/OOb4f3gM8W3IwdImVDa0EaclXiIFx9q1j7pT5vCQ5ctqUlG3Lje0ZHNeeEpnEAAnKydjtHYAWxgnWMNY8R0dWNzO8cGIKpRU7LFJsh/O3PAc7sZgQV5ySOIY1okhxXejeAc7qGBaynHW+X0rQM8wvIdcCdCkuxPOYZK8cYVR7AFBCXDUSK0diwwEQqOUKxQf5FaPtBkI13mEI+n40ICbHqcLX7x6MgK+83sHhpDHQtee70Yy2xXvGN+GM+RIv5KLCr7EHJQahYd8teg+NC1vnRxyWEpgTSFXUKNjsRpA6tp1n4wqWer5xKKH2veNXfTBp+XkMxhdWYUFe+RZLi9GXC70Ty9H2LiwTk7udcnvyfUvLaezrJJnVlGMuv10ssh5U5/KeIFLH5ESrZYp9997x8GQChmj0ZFxNiL5JMuEzLcNNdOWcVOobRrsFv+lY7ArfUnBb6/tEv+5XTHaAqOVG04a9/we1NU6tBPJ6T2k7u7wz322OaRW3p1np5t4xB6/ilpsTpblnV2F//3fNQ7Bm1VnnyRYxtXj69CmKtYTHj277TtMexJKWY28nWuHxcb6mpbl6e/ejlLs8e5RXET4VZkNm1jpJt+nDP8oJC+BVH7ZtoZAAQiaE21W8vb7C24bzblzFcwnLzW7LShwO26vOQzSYIi6G+wdj8AfoKFHLeY26yIqXP71BYHawiDnjl5MfS9aaOnazHXlfsq1jOgfVWUA47jiDjmFIZKTn4LCSFEPLwWY4TbzgNGrYJ3ZoJaWY9KhL8UJYsc5MrOHLzX5Zkfj8qnYBeG1kDNFrBQOqU1TdSoiavFfkX0607lUlBsVarBlA9sppV/Q3MW/6jmsDZbFM6t5TgpfASBSWnDUl5I+DQ/BsORuOFA+Py0dPDmHpEoWyQxnw8Pjw0ZMORx1Zc2TxyBo+yn7FruSnnkmzBFHcVT1YQ4aWLnPRur7OK3jF6RKe0pJBbeyDZVCxt663v4id+gAfwxJe8gfT9aLL0sypPs+jMLiRXKGeucPDY3xeICaoUcrSKKcVp9tusw8Pq2797w2r/Y9q6aHnvhPyXFuFSbwfMdHuxztPtOzxtyba/ic20U7jmtPrrO4nOdfy962LoTA0tOLteLM45JFgnAIbVkJXmP6bCfWzMgKZrBhvJbi41vwnpVF88bz6bTabfTmE/YzDqnr57OQFVpQkF4p+s0Eueu1VHCJEG5bN/2kmvc5DqPwhzqdG0iDixuJ07Im9PwEQHkBJjA4AAA==',
  cordis: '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',
}

const officialSha256 = {
  standard: '9319099c4137596bee93ce923f8b87ccb5144d99ebdd8c72748cd8b70c834358',
  ptc: 'ad708c3b4e9734f90539e2b789838a3d2f049b3e079f89fab0341becde2f945a',
  minimal: 'fe16a3f788cda556b6c03029e4310a01e666ba749a26eca657911a1e3a71afc2',
  cordis: 'd55232524b2c635732be53bae96ec1a7d5d8e63df6518e2324d35359ab4398e0',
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
  assert.ok(result.stdout.includes(`Checked shell topology and all four presets against ${upstreamName}@${version} (${mode})`),
    `Unexpected checker confirmation: ${result.stdout}`)
}

function assertRejected(result, pattern) {
  assert.equal(result.error, undefined, result.error?.message)
  assert.equal(result.signal, null, `Checker was terminated instead of reporting a validation error: ${result.stderr}`)
  assert.notEqual(result.status, 0, `Checker accepted an invalid fixture:\n${result.stdout}`)
  assert.match(result.stderr, pattern)
}

test('accepts the complete official 0.4.0-alpha.1 fixture and derives its manifest version', (t) => {
  const dir = makeUpstream(t)
  assertAccepted(run(['--upstream', dir]), baselineVersion)
  assertAccepted(run(['--upstream', dir, '--version', baselineVersion]), baselineVersion)
})

test('accepts the project patch against the pinned 0.4.0-alpha.1 baseline', () => {
  assertAccepted(run([]), baselineVersion, `pinned ${baselineVersion} baseline`)
})

for (const [key, from, to] of [
  ['read', 'false', 'true'], ['readImage', 'true', 'false'],
  ['write', 'false', 'true'], ['edit', 'false', 'true'],
]) {
  test(`rejects changing minimal's native ${key} switch`, (t) => {
    const file = makeProjectPatch(t, text => mutatePreset(text, 'minimal', preset =>
      replaceOnce(preset, `          ${key}: ${from}`, `          ${key}: ${to}`)))
    assertRejected(run([file]), /minimal: native file-tool rows differ from the official contract/)
  })
}

for (const extra of [
  "      - id: tool-fs-search\n        name: '@deepseek-ai/dsh-tool-fs-search'\n        config:\n          sampleOverCapGlobResults: false\n",
  "      - id: present\n        name: '@deepseek-ai/dsh-tool-present'\n",
  "      - id: extra-read\n        name: '@deepseek-ai/dsh-tool-fs'\n",
]) {
  test(`rejects adding ${extra.split('\n')[0].trim()} to native minimal`, (t) => {
    const file = makeProjectPatch(t, text => mutatePreset(text, 'minimal', preset =>
      replaceOnce(preset, '      - id: compaction\n', extra + '      - id: compaction\n')))
    assertRejected(run([file]), /minimal: native file-tool rows differ from the official contract/)
  })
}

for (const id of ['standard', 'ptc', 'cordis']) {
  const mutations = [
    ['replace read provider', "name: '@deepseek-ai/dsh-tool-fs'", "name: '@example/custom-files'"],
    ['disable native read', "        name: '@deepseek-ai/dsh-tool-fs'\n", "        name: '@deepseek-ai/dsh-tool-fs'\n        config:\n          read: false\n"],
    ['change native search configuration', 'sampleOverCapGlobResults: false', 'sampleOverCapGlobResults: true'],
    ['remove native search', "      - id: tool-fs-search\n        name: '@deepseek-ai/dsh-tool-fs-search'\n        config:\n          sampleOverCapGlobResults: false\n", ''],
    ['remove native present', "      - id: present\n        name: '@deepseek-ai/dsh-tool-present'\n", ''],
    ['duplicate native read', "        name: '@deepseek-ai/dsh-tool-fs'\n", "        name: '@deepseek-ai/dsh-tool-fs'\n      - id: duplicate-read\n        name: '@deepseek-ai/dsh-tool-fs'\n"],
  ]
  for (const [label, from, to] of mutations) {
    test(`rejects ${id}: ${label}`, (t) => {
      const file = makeProjectPatch(t, text => mutatePreset(text, id, preset => replaceOnce(preset, from, to)))
      assertRejected(run([file]), new RegExp(`${id}: native file-tool rows differ from the official contract`))
    })
  }
}

test('rejects upstream file-tool drift without changing the official baseline', (t) => {
  const minimal = replaceOnce(official.minimal, '              read: false', '              read: true')
  const full = replaceOnce(official.standard, "name: '@deepseek-ai/dsh-tool-fs'", "name: '@example/custom-files'")
  assertRejected(run(['--upstream', makeUpstream(t, { presets: { minimal } })]),
    /minimal: native file-tool rows differ from the official contract/)
  assertRejected(run(['--upstream', makeUpstream(t, { presets: { standard: full } })]),
    /standard: native file-tool rows differ from the official contract/)
})

test('rejects dropping progress-updates from the project standard preset', (t) => {
  const row = "      - id: progress-updates\n        name: '@deepseek-ai/dsh-progress-updates'\n"
  const file = makeProjectPatch(t, text => mutatePreset(text, 'standard', preset => replaceOnce(preset, row, '')))
  assertRejected(run([file]),
    /standard: non-shell settings drifted from @deepseek-ai\/dsh-web-app@0\.4\.0-alpha\.1/)
})

test('rejects restoring removed workflow rows in the project standard preset', (t) => {
  const row = [
    '      - id: workflow-ptc',
    "        name: '@deepseek-ai/dsh-workflow-ptc'",
    '        config:',
    '          provider: spawn',
    '',
  ].join('\n')
  const file = makeProjectPatch(t, text => mutatePreset(text, 'standard', preset =>
    replaceOnce(preset, '      - id: tool-ask-user\n', row + '      - id: tool-ask-user\n')))
  assertRejected(run([file]),
    /standard: non-shell settings drifted from @deepseek-ai\/dsh-web-app@0\.4\.0-alpha\.1/)
})

test('rejects upstream drift in the new progress-updates row', (t) => {
  const standard = replaceOnce(official.standard, "name: '@deepseek-ai/dsh-progress-updates'", "name: '@example/replacement-progress'")
  const dir = makeUpstream(t, { presets: { standard } })
  assertRejected(run(['--upstream', dir]),
    /standard: non-shell preset settings differ from @deepseek-ai\/dsh-web-app@0\.4\.0-alpha\.1/)
})

test('rejects an old workflow row reappearing in the upstream ptc preset', (t) => {
  const row = [
    '          - id: tool-workflow',
    "            name: '@deepseek-ai/dsh-tool-workflow'",
    '',
  ].join('\n')
  const ptc = replaceOnce(official.ptc, '          - id: tool-ask-user\n', row + '          - id: tool-ask-user\n')
  const dir = makeUpstream(t, { presets: { ptc } })
  assertRejected(run(['--upstream', dir]),
    /ptc: non-shell preset settings differ from @deepseek-ai\/dsh-web-app@0\.4\.0-alpha\.1/)
})

test(`accepts audited ${baselineVersion} and reports its manifest version`, (t) => {
  const dir = makeUpstream(t)
  assertAccepted(run(['--upstream', dir]), baselineVersion)
  assertAccepted(run(['--version', baselineVersion]), baselineVersion, `pinned ${baselineVersion} baseline`)
})

test('accepts in-range manifests when their actual preset structure matches', (t) => {
  // Relabelled fixtures exercise range handling, not real future-release audits.
  for (const version of ['0.4.0-alpha.2', '0.4.0-rc.1', '0.4.0', '0.4.1', '0.4.99']) {
    const dir = makeUpstream(t, { version })
    assertAccepted(run(['--upstream', dir]), version)
    assertAccepted(run(['--upstream', dir, '--version', version]), version)
    assertRejected(run(['--version', version]), /has no pinned baseline; pass --upstream/)
  }
})

test('rejects out-of-range versions even when every baseline file is present', (t) => {
  for (const version of ['0.3.0-rc.1', '0.3.0-rc.5', '0.3.0', '0.4.0-alpha.0', '0.4.1-alpha.1', '0.5.0-alpha.1', '0.5.0', '9.9.9', 'not-a-version']) {
    const dir = makeUpstream(t, { version })
    const pattern = new RegExp(`Unsupported ${escapeRegex(upstreamName)} version ${escapeRegex(version)}; supported range: `)
    assertRejected(run(['--upstream', dir]), pattern)
    assertRejected(run(['--upstream', dir, '--version', version]), pattern)
  }
  assertRejected(run(['--version', '0.3.0-rc.5']), /Unsupported @deepseek-ai\/dsh-web-app version 0\.3\.0-rc\.5/)
})

test('rejects in-range upstream drift rather than trusting the version range', (t) => {
  const standard = replaceOnce(official.standard, "name: '@deepseek-ai/dsh-progress-updates'", "name: '@example/changed-progress'")
  const dir = makeUpstream(t, { version: '0.4.1', presets: { standard } })
  assertRejected(run(['--upstream', dir]), /standard: non-shell preset settings differ from @deepseek-ai\/dsh-web-app@0\.4\.1/)
})

test('rejects a missing upstream one-shot shell row instead of filtering the id away', (t) => {
  const row = [
    '          - id: tool-bash',
    "            name: '@deepseek-ai/dsh-tool-bash'",
    "            disabled: !!js process.platform === 'win32'",
    '',
  ].join('\n')
  const standard = replaceOnce(official.standard, row, '')
  const dir = makeUpstream(t, { presets: { standard } })
  assertRejected(run(['--upstream', dir]), /standard: 0\.4\.0-alpha\.1 upstream one-shot shell rows changed; re-audit the overrides/)
})

test('rejects an upstream one-shot shell package replacement', (t) => {
  const standard = replaceOnce(official.standard, "name: '@deepseek-ai/dsh-tool-pwsh'", "name: '@example/replacement-pwsh'")
  const dir = makeUpstream(t, { presets: { standard } })
  assertRejected(run(['--upstream', dir]), /standard: 0\.4\.0-alpha\.1 upstream one-shot shell rows changed; re-audit the overrides/)
})

test('rejects an upstream persistent tool package replacement', (t) => {
  const minimal = replaceOnce(official.minimal, "name: '@deepseek-ai/dsh-tool-bash-persistent'", "name: '@example/replacement-bash'")
  const dir = makeUpstream(t, { presets: { minimal } })
  assertRejected(run(['--upstream', dir]), /minimal: 0\.4\.0-alpha\.1 upstream persistent bash tool changed/)
})

test('rejects an upstream persistent terminal dialect change', (t) => {
  const minimal = replaceOnce(official.minimal, '                  shellDialect: pwsh\n', '                  shellDialect: bash\n')
  const dir = makeUpstream(t, { presets: { minimal } })
  assertRejected(run(['--upstream', dir]), /minimal: 0\.4\.0-alpha\.1 upstream pwsh terminal changed/)
})

test('rejects weakened isolation in the upstream minimal terminal group', (t) => {
  const minimal = replaceOnce(official.minimal, 'terminals: true', 'terminals: false')
  const dir = makeUpstream(t, { presets: { minimal } })
  assertRejected(run(['--upstream', dir]), /minimal: 0\.4\.0-alpha\.1 upstream terminal group changed; re-audit the overrides/)
})

test('rejects weakened isolation in the project minimal terminal group', (t) => {
  const file = makeProjectPatch(t, text => replaceOnce(text, 'terminals: true', 'terminals: false'))
  assertRejected(run([file]), /minimal: both persistent shells must stay in a terminal-only isolated group/)
})

test('rejects replacing the single terminal service shared by the project minimal tools', (t) => {
  const file = makeProjectPatch(t, text => replaceOnce(text, "name: '@deepseek-ai/dsh-terminal'", "name: '@example/replacement-terminal'"))
  assertRejected(run([file]), /minimal: both persistent tools must share one official terminal service/)
})

test('rejects registering the project pwsh persistent terminal under a non-pwsh backend name', (t) => {
  const file = makeProjectPatch(t, text => replaceOnce(
    text,
    "          - id: pwsh-terminal\n            name: '@deepseek-ai/dsh-terminal-bash'\n            config:\n              backendType: coreutils-pwsh",
    "          - id: pwsh-terminal\n            name: '@deepseek-ai/dsh-terminal-bash'\n            config:\n              backendType: coreutils-bash",
  ))
  assertRejected(run([file]), /minimal: persistent pwsh must use the official pwsh-dialect terminal backend/)
})

test('rejects pairing the project persistent pwsh tool with the Bash terminal backend', (t) => {
  const file = makeProjectPatch(t, text => replaceOnce(
    text,
    "          - id: persistent-pwsh\n            name: '@deepseek-ai/dsh-tool-pwsh-persistent'\n            config:\n              backendType: coreutils-pwsh",
    "          - id: persistent-pwsh\n            name: '@deepseek-ai/dsh-tool-pwsh-persistent'\n            config:\n              backendType: coreutils-bash",
  ))
  assertRejected(run([file]), /minimal: persistent pwsh must pair with its own backend without losing state between calls/)
})

test('rejects weakening a project one-shot shell realm', (t) => {
  // Replace only the first realm (standard's pwsh-shell); the other five stay intact.
  const file = makeProjectPatch(t, text => text.replace('          shell: true', '          shell: false'))
  assertRejected(run([file]), /standard: both shell executors must stay in separate preset-local realms/)
})

test('rejects an upstream package with the wrong name or explicit version mismatch', (t) => {
  const wrongName = makeUpstream(t, { name: '@example/not-web-app' })
  assertRejected(run(['--upstream', wrongName]), /Expected an unpacked @deepseek-ai\/dsh-web-app package, got @example\/not-web-app/)
  const wrongVersion = makeUpstream(t)
  assertRejected(run(['--upstream', wrongVersion, '--version', '0.3.0-rc.3']),
    /Expected @deepseek-ai\/dsh-web-app@0\.3\.0-rc\.3, got 0\.4\.0-alpha\.1/)
})

test('reports extra positional arguments as a usage error', () => {
  assertRejected(run(['one', 'two']),
    /Usage: node scripts\/parse-patch\.mjs \[patch-file\] \[--upstream <web-app package directory>\] \[--version <version>\]/)
})

test('rejects unknown options and an upstream option without a value', () => {
  assertRejected(run(['--unknown-option']), /Unknown option '--unknown-option'/)
  assertRejected(run(['--upstream']), /--upstream/)
})
