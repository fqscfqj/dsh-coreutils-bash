import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const executable = process.env.DSH_NODE_EXECUTABLE
assert.ok(executable && process.env.DSH_INSTALL_DIR,
  'test:native requires DSH_NODE_EXECUTABLE and DSH_INSTALL_DIR from the current DSH environment')
const result = spawnSync(executable, [fileURLToPath(new URL('./test-native-files.cjs', import.meta.url))], {
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
  windowsHide: true,
  encoding: 'utf8',
  timeout: 30000,
  maxBuffer: 1024 * 1024,
})
if (result.stdout) process.stdout.write(result.stdout)
if (result.stderr) process.stderr.write(result.stderr)
if (result.error) throw result.error
assert.equal(result.signal, null, `Native file protocol test was terminated: ${result.signal}`)
process.exitCode = result.status ?? 1
