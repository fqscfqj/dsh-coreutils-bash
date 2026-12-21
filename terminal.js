import z from '@deepseek-ai/schemastery'
import { BashTerminalBackend } from '@deepseek-ai/dsh-terminal-bash'
import { resolveCoreutilsRuntime, runtimeEnvironment, terminalShellArgs } from './resolve.js'

export const name = 'coreutils-terminal'
export const inject = ['terminals', 'sandboxPolicy', 'subprocess', 'workingDirectory']

export const Config = z.object({
  backendType: z.string().default('coreutils-bash'),
  shellDialect: z.union(['bash']).default('bash'),
  shellPath: z.string().required(false),
  shellArgs: z.array(z.string()).required(false),
  bashPath: z.string().required(false),
  coreutilsPath: z.string().required(false),
  coreutilsBinPath: z.string().required(false),
  findProvider: z.union(['gnu', 'coreutils']).default('gnu'),
  rows: z.number().default(40),
  cols: z.number().default(160),
  scrollbackLines: z.number().default(10000),
  scrollbackMaxBytes: z.number().default(4 * 1024 * 1024),
  maxReadBytes: z.number().default(256 * 1024),
  pollIntervalMs: z.number().default(50),
  exactProbeAfterMs: z.number().default(150),
  idleSilenceMs: z.number().default(3000),
  handoffGraceMs: z.number().default(500),
  promptTailGraceMs: z.number().default(0),
  timeoutMs: z.number().default(30000),
  disposeGraceMs: z.number().default(3000)
})

export function resolveConfig(config = {}) {
  config = Config(config)
  validateTerminalConfig(config)
  const runtime = resolveCoreutilsRuntime({ ...config, bashPath: config.shellPath?.trim() || config.bashPath })
  return {
    ...config,
    shellDialect: 'bash',
    shellPath: runtime.bashPath,
    shellArgs: terminalShellArgs(config),
    backendType: config.backendType.trim(),
    coreutilsRuntime: runtime
  }
}

export function validateTerminalConfig(config) {
  if (typeof config.backendType !== 'string' || !config.backendType.trim()) {
    throw new Error('coreutils-terminal: backendType must be non-empty')
  }
  const positive = ['rows', 'cols', 'scrollbackLines', 'scrollbackMaxBytes', 'maxReadBytes', 'pollIntervalMs', 'exactProbeAfterMs', 'timeoutMs', 'idleSilenceMs', 'handoffGraceMs', 'disposeGraceMs']
  const nonNegative = ['promptTailGraceMs']
  for (const key of positive) {
    if (!Number.isSafeInteger(config[key]) || config[key] <= 0) {
      throw new Error(`coreutils-terminal: ${key} must be a positive safe integer`)
    }
  }
  for (const key of nonNegative) {
    if (!Number.isSafeInteger(config[key]) || config[key] < 0) {
      throw new Error(`coreutils-terminal: ${key} must be a non-negative safe integer`)
    }
  }
  if (config.maxReadBytes > config.scrollbackMaxBytes) {
    throw new Error('coreutils-terminal: maxReadBytes must not exceed scrollbackMaxBytes')
  }
  if (config.handoffGraceMs < config.pollIntervalMs) {
    throw new Error('coreutils-terminal: handoffGraceMs must be at least pollIntervalMs')
  }
  if (config.promptTailGraceMs !== 0 && config.promptTailGraceMs < config.pollIntervalMs) {
    throw new Error('coreutils-terminal: promptTailGraceMs must be zero or at least pollIntervalMs')
  }
  for (const key of ['timeoutMs', 'pollIntervalMs', 'disposeGraceMs']) {
    if (config[key] > 2147483647) {
      throw new Error(`coreutils-terminal: ${key} must not exceed 2147483647 (timer limit)`)
    }
  }
}

class CoreutilsBashTerminalBackend extends BashTerminalBackend {
  constructor(ctx, config) {
    const runtime = config.coreutilsRuntime
    super(ctx, config, (spec) => {
      return ctx.subprocess.spawnTerminal({
        ...spec,
        env: {
          ...runtimeEnvironment(runtime, spec.env),
          NO_COLOR: '1'
        }
      })
    })
  }
}

export function apply(ctx, config) {
  ctx.terminals.registerBackend(new CoreutilsBashTerminalBackend(ctx, resolveConfig(config)))
}
