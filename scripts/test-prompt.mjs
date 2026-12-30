import assert from 'node:assert/strict'
import test from 'node:test'
import * as promptModule from '../prompt.js'
import { apply, Config, inject, name } from '../prompt.js'

// Mirrors cordis-plugin-loader's `Loader.unwrapExports()`, which picks `default` first.
function unwrapExports(exports) {
  if (exports === null || exports === undefined) return exports
  exports = exports.default ?? exports
  if (!exports.__esModule) return exports
  return exports.default ?? exports
}

function harness({ shell, terminals } = {}) {
  const sections = []
  const disposers = []
  const ctx = {
    get: (key) => (key === 'shell' ? shell : key === 'terminals' ? terminals : undefined),
    systemPrompt: {
      section(definition) {
        sections.push(definition)
        const dispose = () => {}
        disposers.push(dispose)
        return dispose
      },
      getSectionOrder(orderName) {
        assert.equal(orderName, 'TOOL_BASH')
        return 1000
      },
    },
  }
  return { ctx, sections, disposers }
}

function coreutilsShell({ program = { dialect: 'bash', executable: 'C:\\tools\\bash.exe' } } = {}) {
  return {
    runtime: () => ({ bashPath: program.executable }),
    get program() {
      if (program.throw) throw new Error('Coreutils path is incomplete')
      return program
    },
  }
}

function terminalsWith(types) {
  return { listBackends: () => types }
}

test('declares the plugin name and the systemPrompt injection', () => {
  assert.equal(name, 'coreutils-bash-guidance')
  assert.deepEqual(inject, ['systemPrompt'])
})

test('keeps the plugin shape the Loader sees after unwrapping exports', () => {
  assert.equal('default' in promptModule, false, 'a default export hides inject and Config from the Loader')
  const plugin = unwrapExports(promptModule)
  assert.equal(typeof plugin.apply, 'function')
  assert.equal(plugin.name, 'coreutils-bash-guidance')
  assert.deepEqual(plugin.inject, ['systemPrompt'])
  assert.equal(plugin.Config, Config)
})

test('registers one section directly after the bash tool guidance', () => {
  const { ctx, sections } = harness({ shell: coreutilsShell() })
  apply(ctx, {})
  assert.equal(sections.length, 1)
  const [section] = sections
  assert.equal(section.name, 'coreutils-bash:availability')
  assert.equal(section.order, 1001)
  assert.equal(section.interpolate, false)
  assert.equal(typeof section.text, 'function')
  assert.ok(section.retirement.trim().length > 0)
})

test('claims the one-shot bash tool only while the Coreutils executor resolves', () => {
  const { ctx, sections } = harness({ shell: coreutilsShell() })
  apply(ctx, { oneShot: true, persistent: false })
  const text = sections[0].text({})
  assert.match(text, /`bash` tool is available and runs real Bash/)
  assert.match(text, /Microsoft Coreutils/)
  assert.doesNotMatch(text, /persistent native Bash terminal/)

  const broken = harness({ shell: coreutilsShell({ program: { throw: true } }) })
  apply(broken.ctx, { oneShot: true, persistent: false })
  assert.equal(broken.sections[0].text({}), '', 'an unresolvable runtime must not advertise bash')
})

test('stays silent without a Coreutils shell provider', () => {
  const missing = harness()
  apply(missing.ctx, { oneShot: true })
  assert.equal(missing.sections[0].text({}), '')

  // Upstream bash-local exposes no runtime() seam, so it is never claimed.
  const upstream = harness({ shell: { program: { dialect: 'bash', executable: 'bash' } } })
  apply(upstream.ctx, { oneShot: true })
  assert.equal(upstream.sections[0].text({}), '')
})

test('claims the persistent Bash terminal only when its backend is registered', () => {
  const registered = harness({ terminals: terminalsWith(['shell', 'coreutils-bash']) })
  apply(registered.ctx, { oneShot: false, persistent: true })
  const text = registered.sections[0].text({})
  assert.match(text, /persistent native Bash terminal/)
  assert.doesNotMatch(text, /`bash` tool is available/)

  const absent = harness({ terminals: terminalsWith(['shell']) })
  apply(absent.ctx, { oneShot: false, persistent: true })
  assert.equal(absent.sections[0].text({}), '')

  const noRegistry = harness()
  apply(noRegistry.ctx, { oneShot: false, persistent: true })
  assert.equal(noRegistry.sections[0].text({}), '')
})

test('renders both paragraphs when both capabilities are live', () => {
  const { ctx, sections } = harness({
    shell: coreutilsShell(),
    terminals: terminalsWith(['coreutils-bash']),
  })
  apply(ctx, { oneShot: true, persistent: true })
  const text = sections[0].text({})
  assert.match(text, /`bash` tool is available/)
  assert.match(text, /persistent native Bash terminal/)
})

test('honours an explicit text override and an explicit order', () => {
  const { ctx, sections } = harness({ shell: coreutilsShell() })
  apply(ctx, { text: 'Custom guidance.', order: 42 })
  assert.equal(sections[0].order, 42)
  assert.equal(sections[0].text({}), 'Custom guidance.')

  const silent = harness({ shell: coreutilsShell() })
  apply(silent.ctx, { text: 'Custom guidance.', oneShot: false, persistent: false })
  assert.equal(silent.sections[0].text({}), '', 'a declared capability must still be verified')
})

test('registers nothing when no capability is declared', () => {
  const { ctx, sections } = harness({ shell: coreutilsShell() })
  apply(ctx, { oneShot: false, persistent: false })
  assert.equal(sections.length, 0)
})

test('returns the section disposer so Cordis owns the registration', () => {
  const { ctx, disposers } = harness({ shell: coreutilsShell() })
  const dispose = apply(ctx, {})
  assert.equal(dispose, disposers[0])

  const silent = harness({ shell: coreutilsShell() })
  assert.equal(apply(silent.ctx, { oneShot: false, persistent: false }), undefined)
})

test('config defaults describe the one-shot capability', () => {
  const config = Config({})
  assert.equal(config.oneShot, true)
  assert.equal(config.persistent, false)
  assert.equal(config.backendType, 'coreutils-bash')
  assert.equal(config.text, undefined)
  assert.equal(config.order, undefined)
})
