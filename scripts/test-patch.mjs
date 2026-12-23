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
const baselineVersion = '0.3.0-rc.5'

// Verbatim official 0.3.0-rc.5 presets, embedded with gzip/base64 so this test is
// self-contained in the published scripts/*.mjs. The SHA-256 values below anchor
// the snapshots to npm rc.1–rc.5 (the four files are byte-identical).
const officialGzip = {
  standard: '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',
  ptc: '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',
  minimal: 'H4sIAAAAAAACCtVXXW/cRBR9z684aRAGFG/Slr4YVaIqfQCRErVFBYmH3PXcXV8ynrHmXu8mEj8ejdfbpIm3JEVA8dPacz/OOb4f3gM8W3IwdImVDa0EaclXiIFx9q1j7pT5vCQ5ctqUlG3Lje0ZHNeeEpnEAAnKydjtHYAWxgnWMNY8R0dWNzO8cGIKpRU7LFJsh/O3PAc7sZgQV5ySOIY1okhxXejeAc7qGBaynHW+X0rQM8wvIdcCdCkuxPOYZK8cYVR7AFBCXDUSK0diwwEQqOUKxQf5FaPtBkI13mEI+n40ICbHqcLX7x6MgK+83sHhpDHQtee70Yy2xXvGN+GM+RIv5KLCr7EHJQahYd8teg+NC1vnRxyWEpgTSFXUKNjsRpA6tp1n4wqWer5xKKH2veNXfTBp+XkMxhdWYUFe+RZLi9GXC70Ty9H2LiwTk7udcnvyfUvLaezrJJnVlGMuv10ssh5U5/KeIFLH5ESrZYp9997x8GQChmj0ZFxNiL5JMuEzLcNNdOWcVOobRrsFv+lY7ArfUnBb6/tEv+5XTHaAqOVG04a9/we1NU6tBPJ6T2k7u7wz322OaRW3p1np5t4xB6/ilpsTpblnV2F//3fNQ7Bm1VnnyRYxtXj69CmKtYTHj277TtMexJKWY28nWuHxcb6mpbl6e/ejlLs8e5RXET4VZkNm1jpJt+nDP8oJC+BVH7ZtoZAAQiaE21W8vb7C24bzblzFcwnLzW7LShwO26vOQzSYIi6G+wdj8AfoKFHLeY26yIqXP71BYHawiDnjl5MfS9aaOnazHXlfsq1jOgfVWUA47jiDjmFIZKTn4LCSFEPLwWY4TbzgNGrYJ3ZoJaWY9KhL8UJYsc5MrOHLzX5Zkfj8qnYBeG1kDNFrBQOqU1TdSoiavFfkX0607lUlBsVarBlA9sppV/Q3MW/6jmsDZbFM6t5TgpfASBSWnDUl5I+DQ/BsORuOFA+Py0dPDmHpEoWyQxnw8Pjw0ZMORx1Zc2TxyBo+yn7FruSnnkmzBFHcVT1YQ4aWLnPRur7OK3jF6RKe0pJBbeyDZVCxt663v4id+gAfwxJe8gfT9aLL0sypPs+jMLiRXKGeucPDY3xeICaoUcrSKKcVp9tusw8Pq2797w2r/Y9q6aHnvhPyXFuFSbwfMdHuxztPtOzxtyba/ic20U7jmtPrrO4nOdfy962LoTA0tOLteLM45JFgnAIbVkJXmP6bCfWzMgKZrBhvJbi41vwnpVF88bz6bTabfTmE/YzDqnr57OQFVpQkF4p+s0Eueu1VHCJEG5bN/2kmvc5DqPwhzqdG0iDixuJ07Im9PwEQHkBJjA4AAA==',
  cordis: 'H4sIAAAAAAACCr1Z744btxH/7qcY2x/kA27lixMbjQ5u69hGahRuDTtBUBTFeUTO7tLikhsOeTo5DdCH6BP2SdohVyfdSbJXadNPp9udGc7f3wxn78OzhlyEPhBTBOWDNjwD7wje/14T9Uy0qNA81NxWKKRVIX0PmpTFgNF4B8YxhUj6zn3AOlKA2BIsaQ49RtVO4aU2kYHxkjTUwXf5/Q80B9Im+gD+kkIwmiC2hiH45YTv3If3yrvaNNPepsY4fg/zFZgtAX3wtbE0HHKnGtSY3QEAqMDo2WBXVezKzwEcdjSDySfNmwy0RYPZ8B9kmTeEAfigKczg8fWDQd0NE8B9+K4lkEO0V8ALYy34peOBFkzXW+rIxeJOdBowxdYH87E8aZLR6BRNt4QOFlJg73Dr+WELB9rJDeLbJg5GBKrN1Qx+W916AfAXnwADAYLy2rgGsKSQX1IgLUGS4Pz0U+c12Z9/hvx3uldMS7bP1IkpgEocfWc+Erwg6t8RLeAPGBwxg4lMtt61vsTMOI4hKfEUj3LELtsYn3R49c0qEs/gyePHXz7ZUSaajirlXaSrOEqNbYbJrjjvbTVHbsfJWlPftEQbxrklPYO7dz+wlIwi5mlvMdY+dPD06VOYLI378tEBBfrlMQoI9XEK3P2cAjWPP77mg0IqJgyqPUbWwDImNRilgv98SeE59t9aP39LnGzkGdRomfYr9cHPj7BNqA9Yx6olnSyNF7bm2BWofNeh01Xj0Y6St81wQL/Rsq6pdwX1Fp0zrtkjZ+haTfCpv/E6P5lBDOmmawx7i5F2MM+ie+017eHYH/WNZpWA3A7EHcThNcdkh2X/QTnFKCPVDP6+5+UGlY3LCmXUncK7iKsbjyC5aOwGc7Hvg78khpVPoZDFNvjUtEBXJl7Ik4vM6APw0kTVEmd2JmZpTeWgV11PMgxcElh0TcKGIPpNYwPVomuIoSPMfS8fRLc63yk4H4GuSKVIYOIUnmU1JyyOuaTAmQwtYBOoCP7XP/4JximbSi+S7slL6SbiydDJQ/YdxVZ+rcRLvPhPmxK2a+OdL6+l8WpfHgA5vfHbOdTe6qzyIJi0jECGy/wTfRlJLJb2zWnemQgmHnDn9M7eKL686q0PBLUJHKfwPRM476ouiX9cA4FQ8ykUYCL5JS8UoEO7YsOn+XDVklqw+F8qwOmNaqZ4HVVMaCFQ71kGsNUUXvhitDZRQr0MJooaVg4psRtyM4UhVCE5EAjHGCmwMCnJk4YcDWNhbDFCoCyLIQZU4vm1UN91Jp4Kn48thaVhAoUhrMCneK3yFN4EqimI/zj7oE6u9Oxsa5+Pd5xnSHC0hA5VaxyF1QEfyygmQAMKI1rfiA9XQ05jJ84JnjlHncVACPRjIo6VQiU0EefGmriaiiSmTf1DSJZ4M8yiW4HgTCjHaWIVTJ8948P1SFe8xKlpiCNDYrGxBFxc6L3lc4it56I1Q6AOjQNrOJKWIC+IyhR1w6rkStj0dWxTFqH9RQmupKyEpAzda3yFvkWmWc5cecs7w2ke8CXNS/WUIjmFZSuz+CbT8sQGc7LeNSyJN6oA3hJ7e0kyNihxpMwOUKOKnKd/x32BwVIbyIsLwYeLHKDsWGdXOWjyuPJLR1IO3ijKGdpJOIzgRzc3TTJxVdy/EQwKnTiroMi175AXG9BcthSoZLs1l0Vy65egUggCSXNq8dJIFfmwYCF3GXkUOqiN05LgB+x/jYstJ64BRppsbynSLBd8oZA+OWCNkpkKlIQ1GDwvje924NYIPF8JOvGKI3XnYDS5aOoV9GlujYJnb16dgowHHRYw0Rixqq2YVwScQ44MkBZMQJZirtHYFKgUzSlESeVTQKWojznJ17oVmXTVW6OMuJVTl0uCp/BHyWMjt1CnBAzIZeCMHgJdGlrCPEXQFNFY0tdvJXzoMoQAucY4EvDHrUuVyFya2AqsdLiQJNfEptn4lw9E4weJnGDu6hQUWnu7J4rUoSeU+AwNA8NC+6XL8BwyaGVKhPsQTbQ0LXG+JU0E5fwVF9VG2txQ0dYW5MbsMcMRnQAr994NtZqvrS7yJnekCEqJoi1ev5UPc5JrajnROMABqzhSvy7ygf26CnrkIfmKeqXdMaD8MuKq3q6kGqRc7nHrk9Xwqgz9pH9377oZ9kHwrBDerOApvKrX8Q70gaTypU0Yp3zofVhnf02k54JeuQkU6wEbNEWCkAxSJG0dWTAMyeElGptBRQ6fe9la5DDdGpPyFXy75qMfxp+hMXToElq7Ogc9+KYYWSJ909XTfVN2jxlvfsV5dnPIHh7IuVWuKW9CcrLDOGrs3UiXa6dRo6ff24yTQ+LztWKgPkb6Nt9+4fmeEbLtVZ+N/yXa70o5Zp6PbSBuvdXPWww8g9988fWjPWQt4Zriq7Ovn+wThMYOFF+cPfpqJ9c0WWrwV8416XTSJF5mBD4ylcqVNM3LWkYWIsHb0RHZy31MJIyLFELq4+5t/YCOv0y3Y3QS4DV5scg9Lt2+sHtv/5SPPagVlN3bO7J0GAauyV4MI9dqL9m+SNU+LP6frth73j5PXOyhLAas87Tq43jE2mb63wVxy6PrA45z5prrwNYFeVFJ6xq/eVlzHBAod4fxwoR6zOoMrfXLNxjQWrKv3Jvgm0DMO0m47S6aj9djSfMxatQUVbs388tl+zvTkU/xtWx/z87OzvZrduvbwGeVK/S7/s6fCKp8U85z+iiJt5nGmF127u+E84UJvJvF1c29bUPxm2RsNLIpS5YeTJxszHqM7eRk+sEb92AcqTZB7PgcdZf/mZxMVSCM9JZ+TCbQgzkyfR/syTSU++KDT3/OedijWmBD0w/s3eTk5BQm2Vk8OTmwUZW3R6xThXyMu+lKFlWks8N5Bn/1dW2UQVsNX41O1x90rPlIuuqxIf7b7jK0zLtH7OULw6Edfz676tBhMxIvbrI8zJuJTy7+791V8Uqi/GAyfLd7Pnz4OLn3Ga3CguJxSgnHf6vTvwFjXU5GGx0AAA==',
}

const officialSha256 = {
  standard: 'c218f397bd59dc25064388c06e0940d21d6bf303bb8e2575c23eda283fbb6a2a',
  ptc: '79beac32279a727eb87dff00d0711b0ab993bd2ce079a93c503144692b28f92a',
  minimal: 'fe16a3f788cda556b6c03029e4310a01e666ba749a26eca657911a1e3a71afc2',
  cordis: '43cdb2f654f0cc19da79da62cd3940215114b3ca298321ca6b1ec33aedccd3ca',
}

const official = Object.fromEntries(Object.entries(officialGzip).map(([id, compressed]) => {
  const bytes = gunzipSync(Buffer.from(compressed, 'base64'))
  assert.equal(createHash('sha256').update(bytes).digest('hex'), officialSha256[id],
    `Embedded official rc.5 ${id} fixture is corrupt`)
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

test('accepts the complete official rc.5 fixture and derives its manifest version', (t) => {
  const dir = makeUpstream(t)
  assertAccepted(run(['--upstream', dir]), baselineVersion)
  assertAccepted(run(['--upstream', dir, '--version', baselineVersion]), baselineVersion)
})

test('accepts the project patch against the pinned rc.5 baseline', () => {
  assertAccepted(run([]), baselineVersion, 'pinned rc.5 baseline')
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

for (const version of ['0.3.0-rc.1', '0.3.0-rc.2', '0.3.0-rc.3', '0.3.0-rc.4', '0.3.0-rc.5']) {
  test(`accepts audited ${version} and reports its manifest version`, (t) => {
    const dir = makeUpstream(t, { version })
    assertAccepted(run(['--upstream', dir]), version)
    assertAccepted(run(['--version', version]), version, 'pinned rc.5 baseline')
  })
}

test('rejects unknown upstream versions even when every rc.5 file is present', (t) => {
  for (const version of ['0.3.0-rc.0', '0.3.0-rc.6', '0.3.0', '9.9.9']) {
    const dir = makeUpstream(t, { version })
    const pattern = new RegExp(`Unsupported ${escapeRegex(upstreamName)} version ${escapeRegex(version)}; known versions: `)
    assertRejected(run(['--upstream', dir]), pattern)
    assertRejected(run(['--upstream', dir, '--version', version]), pattern)
  }
  assertRejected(run(['--version', '0.3.0-rc.6']), /Unsupported @deepseek-ai\/dsh-web-app version 0\.3\.0-rc\.6/)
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
  assertRejected(run(['--upstream', dir]), /standard: rc\.5 upstream one-shot shell rows changed; re-audit the overrides/)
})

test('rejects an upstream one-shot shell package replacement', (t) => {
  const standard = replaceOnce(official.standard, "name: '@deepseek-ai/dsh-tool-pwsh'", "name: '@example/replacement-pwsh'")
  const dir = makeUpstream(t, { presets: { standard } })
  assertRejected(run(['--upstream', dir]), /standard: rc\.5 upstream one-shot shell rows changed; re-audit the overrides/)
})

test('rejects an upstream persistent tool package replacement', (t) => {
  const minimal = replaceOnce(official.minimal, "name: '@deepseek-ai/dsh-tool-bash-persistent'", "name: '@example/replacement-bash'")
  const dir = makeUpstream(t, { presets: { minimal } })
  assertRejected(run(['--upstream', dir]), /minimal: rc\.5 upstream persistent bash tool changed/)
})

test('rejects an upstream persistent terminal dialect change', (t) => {
  const minimal = replaceOnce(official.minimal, '                  shellDialect: pwsh\n', '                  shellDialect: bash\n')
  const dir = makeUpstream(t, { presets: { minimal } })
  assertRejected(run(['--upstream', dir]), /minimal: rc\.5 upstream pwsh terminal changed/)
})

test('rejects weakened isolation in the upstream minimal terminal group', (t) => {
  const minimal = replaceOnce(official.minimal, 'terminals: true', 'terminals: false')
  const dir = makeUpstream(t, { presets: { minimal } })
  assertRejected(run(['--upstream', dir]), /minimal: rc\.5 upstream terminal group changed; re-audit the overrides/)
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
    /Expected @deepseek-ai\/dsh-web-app@0\.3\.0-rc\.3, got 0\.3\.0-rc\.5/)
})

test('reports extra positional arguments as a usage error', () => {
  assertRejected(run(['one', 'two']),
    /Usage: node scripts\/parse-patch\.mjs \[patch-file\] \[--upstream <web-app package directory>\] \[--version <version>\]/)
})

test('rejects unknown options and an upstream option without a value', () => {
  assertRejected(run(['--unknown-option']), /Unknown option '--unknown-option'/)
  assertRejected(run(['--upstream']), /--upstream/)
})
