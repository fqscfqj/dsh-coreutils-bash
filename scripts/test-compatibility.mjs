import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import semver from 'semver'

const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const supported = ['0.4.0-alpha.1', '0.4.0-alpha.1.1', '0.4.0-alpha.2', '0.4.0-rc.1', '0.4.0', '0.4.1', '0.4.99']
const unsupported = [
  '0.2.3-alpha.3', '0.3.0-alpha.1', '0.3.0-rc.0', '0.3.0-rc.1.1',
  '0.3.0-rc.3.1', '0.3.0-rc.5', '0.3.0-rc.5.1', '0.3.0-rc.6', '0.3.0', '0.3.1',
  '0.4.0-alpha.0', '0.4.1-alpha.1', '0.5.0-alpha.1', '0.5.0', '1.0.0',
]

test('DSH engine and all host peers accept the 0.4 series and reject other minors', () => {
  const peers = Object.entries(manifest.peerDependencies).filter(([name]) => name.startsWith('@deepseek-ai/dsh-'))
  assert.equal(peers.length, 5)
  for (const [name, range] of [['engines.dsh', manifest.engines.dsh], ...peers]) {
    assert.ok(semver.validRange(range), `${name}: invalid range`)
    assert.equal(range, '^0.4.0-alpha.1', `${name}: keep the 0.4 compatibility range`)
    for (const version of supported) assert.equal(semver.satisfies(version, range), true, `${name} rejects ${version}`)
    for (const version of unsupported) assert.equal(semver.satisfies(version, range), false, `${name} accepts excluded ${version}`)
  }
})

test('development dependencies pin the 0.4 host and framework peers stay within tested minors', () => {
  for (const [name, version] of Object.entries(manifest.devDependencies)) {
    if (name.startsWith('@deepseek-ai/dsh-')) assert.equal(version, '0.4.0-alpha.1', name)
  }
  for (const [name, versions, outside] of [
    ['@deepseek-ai/cordis', ['4.2.2-alpha.3', '4.2.2'], ['4.2.1', '4.2.2-alpha.2', '4.3.0']],
    ['@deepseek-ai/schemastery', ['3.20.2-alpha.3', '3.20.2'], ['3.20.1', '3.20.2-alpha.2', '3.21.0']],
  ]) {
    assert.equal(manifest.peerDependencies[name], `~${versions[0]}`)
    assert.equal(manifest.devDependencies[name], versions[0], `${name}: pin the audited framework`)
    for (const version of versions) assert.equal(semver.satisfies(version, manifest.peerDependencies[name]), true)
    for (const version of outside) assert.equal(semver.satisfies(version, manifest.peerDependencies[name]), false)
  }
})
