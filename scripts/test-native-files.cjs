'use strict'

/**
 * Native file-tool protocol tests for the currently installed DeepSeek Harness.
 *
 * The presets are read from the workspace cordis.patch.yml. Their real fs rows are
 * applied with the official Config/apply exports resolved from the running
 * installation anchor, capturing only tool registration (no UI, React or DOM).
 * Display assertions use the captured tools' own output.render,
 * output.presentationMeta and presentResult functions; no renderer is reimplemented.
 *
 * Run through npm run test:native (or ELECTRON_RUN_AS_NODE=1 <Electron> for an ASAR
 * installation). A plain Node runtime is accepted for a non-ASAR installation.
 */

const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { createRequire } = require('node:module')

const EXPECTED_VERSION = '0.4.0-alpha.1'
const PRESET_IDS = ['standard', 'ptc', 'minimal', 'cordis']
const STANDARD_PRESET_IDS = ['standard', 'ptc', 'cordis']
const REPO_ROOT = path.resolve(__dirname, '..')
const PATCH_FILE = path.join(REPO_ROOT, 'cordis.patch.yml')
const ASAR_PATH = /\.asar(?:[\\/]|$)/i

// yaml comes from this repository's own dependency, never from the DSH installation.
const { parseDocument } = createRequire(path.join(REPO_ROOT, 'package.json'))('yaml')

function checkRuntime() {
  const installDir = process.env.DSH_INSTALL_DIR
  if (typeof installDir !== 'string' || installDir.trim() === '') {
    throw new Error('native file protocol tests require DSH_INSTALL_DIR from the current DSH environment; use npm run test:native')
  }
  const isElectron = process.versions.electron !== undefined
  const insideAsar = ASAR_PATH.test(installDir)
  if (insideAsar && !isElectron) {
    throw new Error(`DSH_INSTALL_DIR points inside an ASAR archive (${installDir}); run these tests with the ASAR-aware Electron runtime (ELECTRON_RUN_AS_NODE=1), not plain Node`)
  }
  if (isElectron && process.env.ELECTRON_RUN_AS_NODE !== '1') {
    throw new Error('the tests are running under Electron without ELECTRON_RUN_AS_NODE=1; launch them through npm run test:native')
  }
  const manifestPath = path.join(installDir, 'package.json')
  let stat
  try {
    stat = fs.statSync(manifestPath)
  } catch (error) {
    throw new Error(`DSH_INSTALL_DIR does not contain a readable package.json: ${manifestPath} (${error.message})`)
  }
  if (!stat.isFile()) throw new Error(`DSH_INSTALL_DIR package.json is not a file: ${manifestPath}`)
  return {
    installDir,
    isElectron,
    manifestPath,
    runtime: isElectron
      ? `Electron ${process.versions.electron} (ELECTRON_RUN_AS_NODE=1, Node ${process.version})`
      : `Node ${process.version}`,
  }
}

function readPatchRows(file) {
  const doc = parseDocument(fs.readFileSync(file, 'utf8'), {
    customTags: [{ tag: 'tag:yaml.org,2002:js', resolve: source => ({ __jsExpr: source }) }],
  })
  const problems = [...doc.errors, ...doc.warnings]
  assert.equal(problems.length, 0, `${file}: ${problems.map(problem => problem.message).join('\n')}`)
  const value = doc.toJS()
  assert.ok(Array.isArray(value), `${file} must contain a YAML entry list`)
  return value
}

function createCapture(fsImplementation, initialServices = {}) {
  const registered = []
  const byName = new Map()
  const events = { inject: [], on: [], emit: [], waterfall: [] }
  const services = { ...initialServices }
  const ctx = {
    fs: fsImplementation,
    workingDirectory: { ensure: async () => undefined },
    tools: {
      register(tool) {
        assert.equal(typeof tool?.name, 'string', 'registered tool must have a name')
        assert.ok(!byName.has(tool.name), `duplicate tool registration: ${tool.name}`)
        registered.push(tool.name)
        byName.set(tool.name, tool)
      },
    },
    inject(names, callback) {
      events.inject.push([...names])
      if (names.every(name => services[name] !== undefined)) callback(ctx)
    },
    on(name) {
      events.on.push(name)
      return () => {}
    },
    get(name) {
      return services[name]
    },
    emit(name) {
      events.emit.push(name)
    },
    waterfall(name, ...args) {
      events.waterfall.push(name)
      const next = args.at(-1)
      return typeof next === 'function' ? next() : undefined
    },
    effect() {
      return () => {}
    },
  }
  return { ctx, registered, byName, events, services, fsRow: undefined, searchRow: undefined }
}

function projectResult(tool, args, value) {
  const content = tool.output.render(args, value)
  const result = { content, isError: false }
  if (tool.output.presentationMeta !== undefined) result.meta = tool.output.presentationMeta(args, value)
  return result
}

function jsonReplay(result) {
  return JSON.parse(JSON.stringify(result))
}

function bodyOfReadEnvelope(text) {
  return /^<path>[^\n]*<\/path>\n<type>file<\/type>\n<content>\n([\s\S]*)\n<\/content>$/u.exec(text)?.[1]
}

function cleanupTemp(root) {
  if (root === undefined || root === null) return false
  const resolvedRoot = path.resolve(root)
  const resolvedTmp = path.resolve(os.tmpdir())
  const relative = path.relative(resolvedTmp, resolvedRoot)
  const base = path.basename(resolvedRoot)
  if (path.dirname(resolvedRoot) !== resolvedTmp || path.isAbsolute(relative) || relative !== base
    || !base.startsWith('dsh-native-files-') || relative.includes(path.sep)) {
    throw new Error(`refusing to remove unexpected temporary path: ${resolvedRoot}`)
  }
  fs.rmSync(resolvedRoot, { recursive: true, force: true })
  if (fs.existsSync(resolvedRoot)) throw new Error(`failed to remove temporary directory: ${resolvedRoot}`)
  return true
}

async function main() {
  const runtime = checkRuntime()
  const installDir = runtime.installDir

  // Validate the anchor manifest before loading anything from its node_modules.
  const anchorManifest = JSON.parse(fs.readFileSync(runtime.manifestPath, 'utf8'))
  if (anchorManifest.name !== '@deepseek-ai/dsh') {
    throw new Error(`DSH_INSTALL_DIR manifest must be @deepseek-ai/dsh, got ${anchorManifest.name}`)
  }
  if (anchorManifest.version !== EXPECTED_VERSION) {
    throw new Error(`native file protocol tests require @deepseek-ai/dsh@${EXPECTED_VERSION}; DSH_INSTALL_DIR reports ${anchorManifest.version}`)
  }

  const fromInstall = createRequire(path.join(installDir, 'package.json'))
  const toolFs = fromInstall('@deepseek-ai/dsh-tool-fs')
  const toolFsSearch = fromInstall('@deepseek-ai/dsh-tool-fs-search')
  const { validateJsonSchemaValue } = fromInstall('@deepseek-ai/dsh-tools')
  const { Context } = fromInstall('@deepseek-ai/cordis')
  const { LocalFileSystem } = fromInstall('@deepseek-ai/dsh-fs-local')

  const installedManifests = {}
  for (const name of ['@deepseek-ai/dsh-tool-fs', '@deepseek-ai/dsh-tool-fs-search']) {
    const manifestFile = fromInstall.resolve(`${name}/package.json`)
    const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'))
    if (manifest.name !== name || manifest.version !== EXPECTED_VERSION) {
      throw new Error(`${name}: resolved ${manifest.name}@${manifest.version} from ${manifestFile}; expected ${name}@${EXPECTED_VERSION}`)
    }
    installedManifests[name] = manifest
  }

  const patchRows = readPatchRows(PATCH_FILE)
  const presetPlugins = new Map()
  for (const id of PRESET_IDS) {
    const row = patchRows.find(candidate => candidate.id === `preset-${id}`)
    assert.ok(row?.config && Array.isArray(row.config.plugins), `${PATCH_FILE}: missing preset-${id}`)
    presetPlugins.set(id, row.config.plugins)
  }

  const results = []
  async function test(name, fn) {
    const index = results.length + 1
    try {
      await fn()
      results.push({ name, ok: true })
      console.log(`ok ${index} - ${name}`)
    } catch (error) {
      results.push({ name, ok: false })
      console.log(`not ok ${index} - ${name}`)
      console.error(error && error.stack ? error.stack : String(error))
    }
  }

  let tempRoot
  let cleanupVerified = false
  try {
    console.log(`native file protocol tests: @deepseek-ai/dsh@${anchorManifest.version} on ${runtime.runtime}`)

    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-native-files-'))
    const spacedDir = path.join(tempRoot, '中文 目录 with spaces')
    fs.mkdirSync(spacedDir, { recursive: true })
    const tsLines = ['const 问候 = "你好，世界"', '// 第二行：分页', 'export const third = 3', '第四行 🚀 emoji', 'console.log("tail")']
    const txtLines = ['第一行', '第二行']
    const tsPath = path.join(spacedDir, '中文 笔记.ts')
    const txtPath = path.join(spacedDir, 'plain notes.txt')
    fs.writeFileSync(tsPath, `${tsLines.join('\n')}\n`, 'utf8')
    fs.writeFileSync(txtPath, `${txtLines.join('\n')}\n`, 'utf8')
    const pngBytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')
    const pngPath = path.join(spacedDir, '像素 图.png')
    fs.writeFileSync(pngPath, pngBytes)

    const rootContext = new Context()
    const realFs = new LocalFileSystem(rootContext, LocalFileSystem.Config({ cwd: tempRoot }))

    const captures = new Map()
    for (const id of PRESET_IDS) {
      const plugins = presetPlugins.get(id)
      const fsRow = plugins.find(row => row.name === '@deepseek-ai/dsh-tool-fs')
      const searchRow = plugins.find(row => row.name === '@deepseek-ai/dsh-tool-fs-search')
      assert.ok(fsRow, `${id}: missing the real tool-fs row`)
      const capture = createCapture(realFs, { attachments: {} })
      capture.fsRow = fsRow
      capture.searchRow = searchRow
      toolFs.apply(capture.ctx, toolFs.Config(fsRow.config ?? {}))
      if (searchRow !== undefined) await toolFsSearch.apply(capture.ctx, toolFsSearch.Config(searchRow.config))
      captures.set(id, capture)
    }

    const executeTool = async (tool, args, exec) => {
      const execution = exec ?? {
        agent: undefined,
        host: undefined,
        callId: `native-test-${tool.name}`,
        name: tool.name,
        signal: AbortSignal.timeout(15000),
      }
      const value = await tool.execute(args, execution)
      const violations = validateJsonSchemaValue(tool.output.schema, value, 'value')
      assert.deepEqual(violations, [], `${tool.name}: canonical value does not satisfy its declared output schema`)
      return value
    }

    await test('runtime: the active runtime matches the installation layout and anchor', () => {
      assert.equal(anchorManifest.name, '@deepseek-ai/dsh')
      assert.equal(anchorManifest.version, EXPECTED_VERSION)
      if (ASAR_PATH.test(installDir)) assert.equal(runtime.isElectron, true, 'an ASAR installation must be read by Electron')
      else assert.ok(runtime.isElectron || process.versions.node !== undefined, 'a non-ASAR installation accepts Electron or plain Node')
      assert.ok(runtime.runtime.length > 0)
    })

    await test(`anchor: @deepseek-ai/dsh-tool-fs and @deepseek-ai/dsh-tool-fs-search resolve as ${EXPECTED_VERSION}`, () => {
      for (const [name, plugin] of [['@deepseek-ai/dsh-tool-fs', toolFs], ['@deepseek-ai/dsh-tool-fs-search', toolFsSearch]]) {
        assert.equal(installedManifests[name].name, name)
        assert.equal(installedManifests[name].version, EXPECTED_VERSION)
        assert.equal(typeof plugin.Config, 'function', `${name} must export Config`)
        assert.equal(typeof plugin.apply, 'function', `${name} must export apply`)
      }
    })

    await test('patch: workspace cordis.patch.yml parses via yaml and lists the four preset rows', () => {
      assert.deepEqual(patchRows.map(row => row.id), [
        'pwsh-sandbox', 'optional-persistent-terminals', 'preset-standard', 'preset-ptc', 'preset-minimal', 'preset-cordis',
      ])
      for (const id of PRESET_IDS) {
        const row = patchRows.find(candidate => candidate.id === `preset-${id}`)
        assert.equal(row.name, '@deepseek-ai/dsh-agent-preset')
        assert.equal(row.config.id, id)
      }
    })

    await test('patch: minimal keeps its original read_image-only fs row and has no search row', () => {
      const plugins = presetPlugins.get('minimal')
      const fsRows = plugins.filter(row => row.name === '@deepseek-ai/dsh-tool-fs')
      assert.equal(fsRows.length, 1)
      assert.deepEqual(fsRows[0], {
        id: 'tool-fs', name: '@deepseek-ai/dsh-tool-fs',
        config: { read: false, readImage: true, write: false, edit: false },
      })
      assert.equal(plugins.some(row => row.name === '@deepseek-ai/dsh-tool-fs-search'), false)
    })

    await test('patch: standard, ptc and cordis keep their real fs-search config and default tool-fs row', () => {
      for (const id of STANDARD_PRESET_IDS) {
        const plugins = presetPlugins.get(id)
        const fsRows = plugins.filter(row => row.name === '@deepseek-ai/dsh-tool-fs')
        const searchRows = plugins.filter(row => row.name === '@deepseek-ai/dsh-tool-fs-search')
        assert.equal(fsRows.length, 1, `${id}: exactly one tool-fs row`)
        assert.equal(fsRows[0].config, undefined, `${id}: tool-fs must use its official defaults`)
        assert.equal(searchRows.length, 1, `${id}: exactly one tool-fs-search row`)
        assert.deepEqual(searchRows[0].config, { sampleOverCapGlobResults: false })
      }
    })

    for (const id of PRESET_IDS) {
      await test(`preset ${id}: real fs rows register the expected official tools and output hooks only`, () => {
        const capture = captures.get(id)
        const expectedNames = id === 'minimal'
          ? ['read_image']
          : ['read', 'read_image', 'write', 'edit', 'apply_patch', 'glob', 'grep']
        assert.deepEqual(capture.registered, expectedNames)
        assert.equal(capture.byName.size, expectedNames.length, 'each tool is registered exactly once')
        assert.equal(capture.fsRow.id, 'tool-fs')
        const attachmentInjects = capture.events.inject.filter(names => names.length === 1 && names[0] === 'attachments')
        assert.equal(attachmentInjects.length, 1, 'read_image registration is gated on the attachments service')
        if (id === 'minimal') {
          assert.equal(capture.searchRow, undefined)
          assert.equal(capture.registered.some(name => name === 'grep' || name === 'glob'), false)
          assert.equal(capture.registered.includes('read'), false)
          assert.deepEqual(capture.events.on, [])
        } else {
          assert.equal(capture.searchRow.id, 'tool-fs-search')
          assert.deepEqual(capture.searchRow.config, { sampleOverCapGlobResults: false })
          assert.deepEqual(capture.events.on, ['tools/post-execute', 'tools/post-execute'])
          const glob = capture.byName.get('glob')
          const grep = capture.byName.get('grep')
          assert.match(glob.description, /keeps the first paths/)
          assert.match(glob.description, /Returns up to 100 paths/)
          assert.match(grep.description, /Returns up to 250 matches/)
        }
        for (const name of expectedNames) {
          const tool = capture.byName.get(name)
          assert.equal(tool.name, name)
          assert.equal(typeof tool.parameters, 'object')
          assert.equal(typeof tool.description, 'string')
          assert.equal(typeof tool.output.schema, 'object')
          assert.equal(typeof tool.output.render, 'function')
          assert.equal(typeof tool.output.presentationMeta, 'function')
        }
        const presenters = id === 'minimal'
          ? []
          : ['read', 'write', 'edit', 'apply_patch', 'grep', 'glob']
        for (const name of presenters) {
          assert.equal(typeof capture.byName.get(name).presentResult, 'function', `${id} ${name} must declare presentResult`)
        }
        assert.equal(capture.byName.get('read_image').presentResult, undefined, 'read_image renders through content, not presentResult')
      })
    }

    const readLines = tsLines.map((text, index) => ({ number: index + 1, text }))
    for (const id of STANDARD_PRESET_IDS) {
      const read = captures.get(id).byName.get('read')

      await test(`read[${id}]: full UTF-8 read keeps Chinese text, the spaced Windows path, numbered lines and lang`, async () => {
        const args = { file_path: tsPath }
        const value = await executeTool(read, args)
        assert.equal(value.path, tsPath)
        assert.ok(value.path.includes(' '), 'fixture path must contain spaces')
        assert.equal(value.offset, 1)
        assert.equal(value.totalLines, 5)
        assert.deepEqual(value.lines, readLines)
        const result = projectResult(read, args, value)
        assert.equal(result.content.length, 1)
        assert.equal(result.content[0].type, 'text')
        const text = result.content[0].text
        assert.ok(text.includes(`<path>${tsPath}</path>`), 'the model-facing envelope must carry the full spaced path')
        assert.ok(text.includes('<type>file</type>'))
        for (const { number, text: lineText } of readLines) assert.ok(text.includes(`${number}: ${lineText}`), `line ${number} must be present`)
        assert.ok(text.includes('(End of file - total 5 lines)'))
        assert.deepEqual(result.meta, { path: tsPath, offset: 1, lines: readLines, totalLines: 5, lang: 'ts' })
      })

      await test(`read[${id}]: offset window, lang and continuation footer replay into the identical read card`, async () => {
        const args = { file_path: tsPath, offset: 2, limit: 2 }
        const value = await executeTool(read, args)
        const windowLines = [{ number: 2, text: tsLines[1] }, { number: 3, text: tsLines[2] }]
        assert.equal(value.offset, 2)
        assert.equal(value.totalLines, 5)
        assert.deepEqual(value.lines, windowLines)
        const result = projectResult(read, args, value)
        const text = result.content[0].text
        assert.ok(text.includes(`2: ${tsLines[1]}\n3: ${tsLines[2]}`))
        assert.ok(text.includes('(Showing lines 2-3 of 5. Use offset=4 to continue.)'))
        assert.ok(!text.includes(`1: ${tsLines[0]}`))
        assert.ok(!text.includes(`4: ${tsLines[3]}`))
        assert.deepEqual(result.meta, { path: tsPath, offset: 2, lines: windowLines, totalLines: 5, lang: 'ts' })
        const replayed = jsonReplay(result)
        assert.deepEqual(replayed, result, 'content and meta must survive JSON serialization unchanged')
        const body = bodyOfReadEnvelope(text)
        assert.ok(body !== undefined, 'official read output must be wrapped in its file envelope')
        const view = read.presentResult(args, replayed)
        assert.deepEqual(view, {
          card: 'read', path: tsPath, offset: 2, lines: windowLines, totalLines: 5, lang: 'ts',
          content: [{ type: 'text', text: body }],
        })
        assert.ok(!view.content[0].text.includes('<path>'), 'the replay body must not repeat the envelope')
        assert.ok(!view.content[0].text.includes('<content>'))
      })

      await test(`read[${id}]: the next offset page reaches EOF and replays with the official lines`, async () => {
        const args = { file_path: tsPath, offset: 4, limit: 2 }
        const value = await executeTool(read, args)
        const pageLines = [{ number: 4, text: tsLines[3] }, { number: 5, text: tsLines[4] }]
        assert.equal(value.offset, 4)
        assert.equal(value.totalLines, 5)
        assert.deepEqual(value.lines, pageLines)
        const result = projectResult(read, args, value)
        const text = result.content[0].text
        assert.ok(text.includes('(End of file - total 5 lines)'))
        assert.ok(!text.includes('Use offset='))
        assert.deepEqual(result.meta, { path: tsPath, offset: 4, lines: pageLines, totalLines: 5, lang: 'ts' })
        const body = bodyOfReadEnvelope(text)
        assert.ok(body !== undefined)
        const view = read.presentResult(args, jsonReplay(result))
        assert.deepEqual(view, {
          card: 'read', path: tsPath, offset: 4, lines: pageLines, totalLines: 5, lang: 'ts',
          content: [{ type: 'text', text: body }],
        })
      })

      await test(`read[${id}]: a plain .txt read omits the optional lang hint from meta and replay`, async () => {
        const args = { file_path: txtPath }
        const value = await executeTool(read, args)
        const plainLines = [{ number: 1, text: txtLines[0] }, { number: 2, text: txtLines[1] }]
        assert.deepEqual(value.lines, plainLines)
        const result = projectResult(read, args, value)
        assert.deepEqual(result.meta, { path: txtPath, offset: 1, lines: plainLines, totalLines: 2 })
        assert.equal(Object.hasOwn(result.meta, 'lang'), false)
        const body = bodyOfReadEnvelope(result.content[0].text)
        assert.ok(body !== undefined)
        const view = read.presentResult(args, jsonReplay(result))
        assert.deepEqual(view, {
          card: 'read', path: txtPath, offset: 1, lines: plainLines, totalLines: 2,
          content: [{ type: 'text', text: body }],
        })
        assert.equal(Object.hasOwn(view, 'lang'), false)
      })

      await test(`read[${id}]: presentResult declines missing and malformed meta without throwing`, async () => {
        const args = { file_path: tsPath, offset: 2, limit: 2 }
        const base = projectResult(read, args, await executeTool(read, args))
        assert.ok(read.presentResult(args, jsonReplay(base)) !== undefined, 'valid replay must produce a card')
        assert.equal(read.presentResult(args, { content: base.content, isError: false }), undefined)
        const withMeta = (mutate) => {
          const copy = jsonReplay(base)
          mutate(copy.meta)
          return copy
        }
        const cases = [
          ['null meta', { ...jsonReplay(base), meta: null }],
          ['array meta', { ...jsonReplay(base), meta: [] }],
          ['path is not a string', withMeta(meta => { meta.path = 7 })],
          ['offset zero', withMeta(meta => { meta.offset = 0 })],
          ['offset fractional', withMeta(meta => { meta.offset = 1.5 })],
          ['totalLines negative', withMeta(meta => { meta.totalLines = -1 })],
          ['totalLines fractional', withMeta(meta => { meta.totalLines = 5.5 })],
          ['lines not an array', withMeta(meta => { meta.lines = {} })],
          ['line number zero', withMeta(meta => { meta.lines[0].number = 0 })],
          ['line number before offset', withMeta(meta => { meta.lines[0].number = 1 })],
          ['line numbers not strictly increasing', withMeta(meta => { meta.lines[1].number = meta.lines[0].number })],
          ['line number beyond totalLines', withMeta(meta => { meta.lines[1].number = 6 })],
          ['line number fractional', withMeta(meta => { meta.lines[0].number = 2.5 })],
          ['line text is not a string', withMeta(meta => { meta.lines[0].text = 42 })],
          ['lang is not a string', withMeta(meta => { meta.lang = 7 })],
          ['missing lines', withMeta(meta => { delete meta.lines })],
        ]
        for (const [label, variant] of cases) {
          assert.equal(read.presentResult(args, variant), undefined, `presentResult must decline: ${label}`)
        }
      })

      await test(`read[${id}]: presentResult declines isError and non-read content`, async () => {
        const args = { file_path: tsPath, offset: 2, limit: 2 }
        const base = jsonReplay(projectResult(read, args, await executeTool(read, args)))
        assert.ok(read.presentResult(args, base) !== undefined, 'valid replay must produce a card')
        assert.equal(read.presentResult(args, { ...base, isError: true }), undefined)
        assert.equal(read.presentResult(args, { ...base, content: [{ type: 'text', text: 'plain result text' }] }), undefined)
        assert.equal(read.presentResult(args, { ...base, content: [...base.content, { type: 'text', text: 'extra' }] }), undefined)
        assert.equal(read.presentResult(args, { ...base, content: [] }), undefined)
        assert.equal(read.presentResult(args, {
          ...base,
          content: [{ type: 'image', attachment: { attachmentId: 'x', mediaType: 'image/png', bytes: 1, width: 1, height: 1 } }],
        }), undefined)
      })
    }

    for (const id of PRESET_IDS) {
      await test(`read_image[${id}]: official execute renders the attachment in content and keeps meta path-only`, async () => {
        const capture = captures.get(id)
        const tool = capture.byName.get('read_image')
        assert.equal(tool.presentResult, undefined)
        const saved = []
        capture.services.attachments = {
          imageLimits: {
            mediaTypes: ['image/png', 'image/jpeg', 'image/webp', 'image/gif'],
            maxImageBytes: 4 * 1024 * 1024,
            maxMessageImageBytes: 8 * 1024 * 1024,
          },
          async saveImage({ data, mediaType, name }) {
            saved.push({ bytes: data.byteLength, mediaType, name })
            return { attachmentId: `native-test-${id}`, mediaType, bytes: data.byteLength, width: 1, height: 1, name }
          },
        }
        capture.services.llm = {
          async resolveModelInfo(provider, model) {
            return { provider, model, inputModalities: ['image'] }
          },
        }
        const args = { file_path: pngPath }
        const exec = {
          agent: {
            options: { provider: 'native-test', model: 'image-capable' },
            session: { requestHeader: () => undefined },
          },
          host: undefined,
          callId: `native-test-image-${id}`,
          name: 'read_image',
          signal: AbortSignal.timeout(15000),
        }
        const value = await executeTool(tool, args, exec)
        assert.equal(value.path, pngPath)
        assert.equal(value.image.attachmentId, `native-test-${id}`)
        assert.equal(value.image.mediaType, 'image/png')
        assert.equal(value.image.bytes, pngBytes.byteLength)
        assert.equal(value.image.width, 1)
        assert.equal(value.image.height, 1)
        assert.equal(value.image.name, '像素 图.png')
        assert.deepEqual(saved, [{ bytes: pngBytes.byteLength, mediaType: 'image/png', name: '像素 图.png' }])
        const content = tool.output.render(args, value)
        assert.equal(content.length, 2)
        assert.equal(content[0].type, 'text')
        assert.ok(content[0].text.includes(`<path>${pngPath}</path>`))
        assert.ok(content[0].text.includes('<type>image</type>'))
        assert.ok(content[0].text.includes(`image/png image, 1x1 px, ${pngBytes.byteLength} bytes`))
        assert.deepEqual(content[1], { type: 'image', attachment: value.image })
        assert.deepEqual(jsonReplay(content), content, 'the image reference must survive JSON replay inside content')
        const meta = tool.output.presentationMeta(args, value)
        assert.deepEqual(meta, { path: pngPath })
        assert.equal(Object.hasOwn(meta, 'image'), false)
        assert.equal(Object.hasOwn(meta, 'attachmentId'), false)
        assert.equal(JSON.stringify(meta).includes(value.image.attachmentId), false, 'meta must not duplicate the attachment reference')
        assert.equal(JSON.stringify(content[1]).includes(value.image.attachmentId), true)
      })
    }

    const rawGrepJson = [
      { type: 'begin', data: { path: { text: 'src/中文 文件.ts' } } },
      { type: 'match', data: { path: { text: 'src/中文 文件.ts' }, line_number: 2, lines: { text: 'export const 问候 = "你好"\n' } } },
      { type: 'match', data: { path: { text: 'src/中文 文件.ts' }, line_number: 4, lines: { text: '// 第二处 匹配\n' } } },
      { type: 'match', data: { path: { text: 'docs/other file.md' }, line_number: 7, lines: { text: '- 匹配项 with spaces\n' } } },
      { type: 'summary', data: { elapsed_total: { secs: 0, nanos: 1, human: '0.000001s' }, stats: {} } },
    ].map(record => JSON.stringify(record)).join('\n')
    const grepMatches = toolFsSearch.parseGrepMatches(rawGrepJson)
    const expectedGrepMatches = [
      { path: 'src/中文 文件.ts', lineNumber: 2, line: 'export const 问候 = "你好"' },
      { path: 'src/中文 文件.ts', lineNumber: 4, line: '// 第二处 匹配' },
      { path: 'docs/other file.md', lineNumber: 7, line: '- 匹配项 with spaces' },
    ]
    const expectedGrepMeta = {
      shape: 'matches',
      files: [
        { path: 'src/中文 文件.ts', matches: [{ lineNumber: 2, line: 'export const 问候 = "你好"' }, { lineNumber: 4, line: '// 第二处 匹配' }] },
        { path: 'docs/other file.md', matches: [{ lineNumber: 7, line: '- 匹配项 with spaces' }] },
      ],
      truncated: false,
      total: 3,
    }
    const grepValue = { matches: grepMatches }
    const grepArgs = { pattern: '匹配|问候', include: '*.{ts,md}' }
    const globPaths = ['src/中文 文件.ts', 'docs/other file.md', '空 目录/read me.txt']
    const globValue = { root: '.', paths: globPaths }
    const globArgs = { pattern: '**/*' }
    const expectedGlobMeta = { shape: 'paths', paths: globPaths, truncated: false, total: 3 }

    await test('grep transport: official parseGrepMatches builds canonical matches from rg --json', () => {
      assert.deepEqual(grepMatches, expectedGrepMatches)
    })

    for (const id of STANDARD_PRESET_IDS) {
      const grep = captures.get(id).byName.get('grep')

      await test(`grep[${id}]: official output.render keeps grouped paths and line-numbered matches`, () => {
        assert.deepEqual(validateJsonSchemaValue(grep.output.schema, grepValue, 'value'), [])
        const content = grep.output.render(grepArgs, grepValue)
        assert.equal(content.length, 1)
        assert.equal(content[0].type, 'text')
        assert.equal(content[0].text, `Found 3 matches\n\n${toolFsSearch.formatGrepMatches(grepMatches)}`)
        assert.ok(content[0].text.includes('src/中文 文件.ts\nLine 2: export const 问候 = "你好"\nLine 4: // 第二处 匹配'))
        assert.ok(content[0].text.includes('docs/other file.md\nLine 7: - 匹配项 with spaces'))
      })

      await test(`grep[${id}]: presentationMeta and JSON-replayed presentResult keep the official search card data`, () => {
        const result = projectResult(grep, grepArgs, grepValue)
        assert.deepEqual(result.meta, expectedGrepMeta)
        const replayed = jsonReplay(result)
        assert.deepEqual(replayed, result)
        const view = grep.presentResult(grepArgs, replayed)
        assert.deepEqual(view, { card: 'search', ...expectedGrepMeta })
        assert.ok(view.files.flatMap(file => file.matches).every(match => typeof match.lineNumber === 'number' && typeof match.line === 'string'))
        assert.equal(view.files[0].path, 'src/中文 文件.ts')
        assert.equal(view.files[1].matches[0].lineNumber, 7)
      })

      await test(`grep[${id}]: presentResult declines absent or malformed meta, the wrong shape and isError`, () => {
        const result = jsonReplay(projectResult(grep, grepArgs, grepValue))
        assert.ok(grep.presentResult(grepArgs, result) !== undefined, 'valid replay must produce a search card')
        assert.equal(grep.presentResult(grepArgs, { content: result.content, isError: false }), undefined)
        assert.equal(grep.presentResult(grepArgs, { ...result, isError: true }), undefined)
        assert.equal(grep.presentResult(grepArgs, { ...result, meta: { shape: 'paths', paths: ['a.ts'], truncated: false, total: 1 } }), undefined)
        assert.equal(grep.presentResult(grepArgs, { ...result, meta: { ...result.meta, total: '3' } }), undefined)
        assert.equal(grep.presentResult(grepArgs, {
          ...result,
          meta: { ...result.meta, files: [{ path: 'a.ts', matches: [{ lineNumber: '2', line: 'x' }] }] },
        }), undefined)
        assert.equal(grep.presentResult(grepArgs, { ...result, meta: null }), undefined)
      })
    }

    for (const id of STANDARD_PRESET_IDS) {
      const glob = captures.get(id).byName.get('glob')

      await test(`glob[${id}]: official output.render lists UTF-8 paths with spaces`, () => {
        assert.deepEqual(validateJsonSchemaValue(glob.output.schema, globValue, 'value'), [])
        const content = glob.output.render(globArgs, globValue)
        assert.equal(content.length, 1)
        assert.equal(content[0].type, 'text')
        assert.equal(content[0].text, globPaths.join('\n'))
        for (const discovered of globPaths) assert.ok(content[0].text.includes(discovered))
      })

      await test(`glob[${id}]: presentationMeta and JSON-replayed presentResult keep the official paths search card`, () => {
        const result = projectResult(glob, globArgs, globValue)
        assert.deepEqual(result.meta, expectedGlobMeta)
        const replayed = jsonReplay(result)
        assert.deepEqual(replayed, result)
        const view = glob.presentResult(globArgs, replayed)
        assert.deepEqual(view, { card: 'search', ...expectedGlobMeta })
        assert.deepEqual(view.paths, globPaths)
        assert.equal(Object.hasOwn(view, 'files'), false)
      })

      await test(`glob[${id}]: presentResult declines absent or malformed meta, the wrong shape and isError`, () => {
        const result = jsonReplay(projectResult(glob, globArgs, globValue))
        assert.ok(glob.presentResult(globArgs, result) !== undefined, 'valid replay must produce a search card')
        assert.equal(glob.presentResult(globArgs, { content: result.content, isError: false }), undefined)
        assert.equal(glob.presentResult(globArgs, { ...result, isError: true }), undefined)
        assert.equal(glob.presentResult(globArgs, { ...result, meta: { shape: 'matches', files: [], truncated: false, total: 0 } }), undefined)
        assert.equal(glob.presentResult(globArgs, { ...result, meta: { ...result.meta, paths: [1, 'b'] } }), undefined)
        assert.equal(glob.presentResult(globArgs, { ...result, meta: { ...result.meta, truncated: 'no' } }), undefined)
        assert.equal(glob.presentResult(globArgs, { ...result, meta: null }), undefined)
      })
    }

    for (const id of STANDARD_PRESET_IDS) {
      await test(`write[${id}]: official create/update results render, project diff meta and replay into the diff card`, async () => {
        const write = captures.get(id).byName.get('write')
        const writePath = path.join(spacedDir, `写入 文件-${id}.ts`)
        const createArgs = { file_path: writePath, content: '第一行\n第二行\n' }
        const created = await executeTool(write, createArgs)
        assert.deepEqual(created, { path: writePath, operation: 'create', before: null, after: createArgs.content })
        const createdResult = projectResult(write, createArgs, created)
        assert.deepEqual(createdResult.content, [{
          type: 'text', text: `<path>${writePath}</path>\n<type>file</type>\n<content>\nCreated file\n</content>`,
        }])
        assert.deepEqual(createdResult.meta, { operation: 'create', path: writePath, diffs: [] })
        assert.deepEqual(write.presentResult(createArgs, jsonReplay(createdResult)), {
          card: 'diff', title: `Write ${writePath}`,
          diffs: [{ path: writePath, oldText: null, newText: createArgs.content }],
        })
        const updateArgs = { file_path: writePath, content: '第一行\n第二行 已改\n第三行\n' }
        const updated = await executeTool(write, updateArgs)
        assert.equal(updated.operation, 'update')
        assert.equal(updated.before, createArgs.content)
        assert.equal(updated.after, updateArgs.content)
        assert.equal(fs.readFileSync(writePath, 'utf8'), updateArgs.content)
        const updatedResult = projectResult(write, updateArgs, updated)
        assert.deepEqual(updatedResult.content, [{
          type: 'text', text: `<path>${writePath}</path>\n<type>file</type>\n<content>\nUpdated file\n</content>`,
        }])
        assert.equal(updatedResult.meta.operation, 'update')
        assert.equal(updatedResult.meta.path, writePath)
        assert.equal(updatedResult.meta.diffs.length, 1)
        const diff = updatedResult.meta.diffs[0]
        assert.equal(diff.path, writePath)
        assert.ok(diff.oldText.includes('第二行'))
        assert.ok(diff.newText.includes('第二行 已改'))
        assert.deepEqual(write.presentResult(updateArgs, jsonReplay(updatedResult)), {
          card: 'diff', title: `Write ${writePath}`, diffs: updatedResult.meta.diffs,
        })
      })

      await test(`edit[${id}]: official edit result renders and replays as a diff card`, async () => {
        const edit = captures.get(id).byName.get('edit')
        const editPath = path.join(spacedDir, `编辑 文件-${id}.ts`)
        fs.writeFileSync(editPath, 'alpha\n第二行\nomega\n', 'utf8')
        const args = { file_path: editPath, old_string: '第二行', new_string: '改后的第二行' }
        const value = await executeTool(edit, args)
        assert.equal(value.path, editPath)
        assert.equal(value.before, 'alpha\n第二行\nomega\n')
        assert.equal(value.after, 'alpha\n改后的第二行\nomega\n')
        assert.equal(fs.readFileSync(editPath, 'utf8'), value.after)
        const result = projectResult(edit, args, value)
        assert.deepEqual(result.content, [{ type: 'text', text: `The file ${editPath} has been updated successfully.` }])
        assert.equal(result.meta.path, editPath)
        assert.equal(result.meta.diffs.length, 1)
        const diff = result.meta.diffs[0]
        assert.equal(diff.path, editPath)
        assert.ok(diff.oldText.includes('第二行') && !diff.oldText.includes('改后的第二行'))
        assert.ok(diff.newText.includes('改后的第二行'))
        assert.deepEqual(edit.presentResult(args, jsonReplay(result)), {
          card: 'diff', title: `Edit ${editPath}`, diffs: result.meta.diffs,
        })
      })

      await test(`apply_patch[${id}]: official commit result renders and replays as a diff card`, async () => {
        const applyPatch = captures.get(id).byName.get('apply_patch')
        const targetName = `补丁 目标-${id}.txt`
        const targetPath = path.join(tempRoot, targetName)
        fs.writeFileSync(targetPath, '第一行\n第二行\n第三行\n', 'utf8')
        const input = ['*** Begin Patch', `*** Update File: ${targetName}`, '@@', '-第二行', '+第二行 已改', '*** End Patch'].join('\n')
        const args = { input }
        const value = await executeTool(applyPatch, args)
        assert.equal(value.phase, 'commit')
        assert.equal(value.cancelled, false)
        assert.deepEqual(value.affectedPaths, [targetPath])
        assert.equal(value.operations.length, 1)
        const operation = value.operations[0]
        assert.equal(operation.kind, 'update')
        assert.equal(operation.status, 'completed')
        assert.equal(operation.path, targetPath)
        assert.equal(fs.readFileSync(targetPath, 'utf8'), '第一行\n第二行 已改\n第三行\n')
        const result = projectResult(applyPatch, args, value)
        assert.deepEqual(result.content, [{
          type: 'text', text: `Success. Updated the following files:\nM ${targetPath}`,
        }])
        assert.equal(result.meta.stopped, false)
        assert.equal(result.meta.diffs.length, 1)
        const diff = result.meta.diffs[0]
        assert.equal(diff.path, targetPath)
        assert.ok(diff.oldText.includes('第二行'))
        assert.ok(diff.newText.includes('第二行 已改'))
        assert.deepEqual(applyPatch.presentResult(args, jsonReplay(result)), {
          card: 'diff', title: 'Apply patch', diffs: result.meta.diffs,
        })
      })
    }
  } finally {
    cleanupVerified = cleanupTemp(tempRoot)
  }

  const failed = results.filter(result => !result.ok)
  console.log(`\n${results.length - failed.length}/${results.length} tests passed against @deepseek-ai/dsh@${EXPECTED_VERSION}`)
  if (cleanupVerified) console.log(`temporary fixtures removed: ${path.resolve(tempRoot)}`)
  if (failed.length > 0) {
    console.error('failed tests:')
    for (const result of failed) console.error(`- ${result.name}`)
    process.exitCode = 1
  }
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : String(error))
  process.exitCode = 1
})
