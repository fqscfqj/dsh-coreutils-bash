import z from '@deepseek-ai/schemastery'
import { SandboxBashExecutor } from '@deepseek-ai/dsh-bash-sandbox'
import { bashCommandArgv, environmentPath, resolveCoreutilsRuntime, runtimeEnvironment, runtimeFingerprint, runtimeNeedsRetry } from './resolve.js'

export const name = 'coreutils-bash'
export const inject = ['subprocess', 'sandbox', 'sandboxPolicy']

export const Config = z.object({
  cwd: z.string().volatile(),
  timeoutMs: z.number().default(120000).volatile(),
  maxTimeoutMs: z.number().default(600000).volatile(),
  maxOutputBytes: z.number().default(64000).volatile(),
  maxSpillBytes: z.number().default(64 * 1024 * 1024).volatile(),
  graceMs: z.number().default(3000).volatile(),
  bashPath: z.string().required(false),
  coreutilsPath: z.string().required(false),
  coreutilsBinPath: z.string().required(false),
  findProvider: z.union(['gnu', 'coreutils']).default('gnu').volatile()
})

function configValue(value) {
  return value !== null && typeof value === 'object' && typeof value.get === 'function' ? value.get() : value
}

function pathConfig(config) {
  return {
    bashPath: configValue(config.bashPath),
    coreutilsPath: configValue(config.coreutilsPath),
    coreutilsBinPath: configValue(config.coreutilsBinPath),
    findProvider: configValue(config.findProvider)
  }
}

export class CoreutilsBashExecutor extends SandboxBashExecutor {
  static inject = inject
  static Config = Config

  runtime() {
    const config = pathConfig(this.config)
    const key = JSON.stringify({ ...config, PATH: environmentPath(), ProgramFiles: process.env.ProgramFiles, LOCALAPPDATA: process.env.LOCALAPPDATA, USERPROFILE: process.env.USERPROFILE })
    if (this.runtimeCache?.key !== key || runtimeNeedsRetry(this.runtimeCache.value) || this.runtimeCache.fingerprint !== runtimeFingerprint(this.runtimeCache.value)) {
      const value = resolveCoreutilsRuntime(config)
      this.runtimeCache = { key, value, fingerprint: runtimeFingerprint(value) }
    }
    return this.runtimeCache.value
  }

  get program() {
    return { dialect: 'bash', executable: this.runtime().bashPath }
  }

  executeArgv(spec, argvOrPrepare, onStarted) {
    // Upstream supplies a direct argv only for full access; restricted calls
    // pass a preparation function that returns the sandbox provider's argv.
    if (typeof argvOrPrepare === 'function') {
      return super.executeArgv(spec, argvOrPrepare, onStarted)
    }
    if (spec.sandboxPolicy?.mode !== 'danger-full-access') {
      return Promise.reject(new Error('coreutils-bash: refusing direct argv without a full-access policy'))
    }
    return super.executeArgv(spec, bashCommandArgv(this.runtime(), spec.command), onStarted)
  }

 // Reuse the shipped 0.4.0-alpha.1 execution seams without reimplementing lifecycle
 // or sandbox result classification. Re-audit these hooks on host upgrades.
  // Reuse the shipped execution seams without reimplementing lifecycle or sandbox
  // result classification. 0.4.1 moved this seam into the shared local executor as
  // spawnSpec(spec, argv, signal); 0.4.0 declared (spec, argv, stdoutMaxBytes, signal).
  // Forward exactly what the host base declares so both arities keep working.
  spawnSpec(spec, argv, ...rest) {
    const base = super.spawnSpec
    const spawn = base.length >= 4 ? base.call(this, spec, argv, ...rest) : base.call(this, spec, argv, rest[0])
   return { ...spawn, env: runtimeEnvironment(this.runtime(), spawn.env) }
 }

  confine(command, policy, signal) {
    return this.ctx.sandbox.confine(bashCommandArgv(this.runtime(), command), policy, signal)
  }
}

export default CoreutilsBashExecutor
