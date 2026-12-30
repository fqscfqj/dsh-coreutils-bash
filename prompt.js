import z from '@deepseek-ai/schemastery'

export const name = 'coreutils-bash-guidance'
export const inject = ['systemPrompt']

// The section only claims what this scope actually mounts. `oneShot` is the
// `bash` tool over the Coreutils executor; `persistent` is the Coreutils Bash
// terminal backend behind the persistent bash tool.
export const Config = z.object({
  oneShot: z.boolean().default(true),
  persistent: z.boolean().default(false),
  backendType: z.string().default('coreutils-bash'),
  text: z.string().required(false),
  order: z.number().required(false)
})

const ONE_SHOT_TEXT = [
  'A native Bash executor is mounted for this agent on this Windows host, so the `bash` tool is available and runs real Bash with Microsoft Coreutils utilities on PATH. It is not WSL and not a translation layer: POSIX syntax — pipelines, globbing, redirection, here-documents, `&&`/`||`, `find`/`grep`/`sed`/`awk` — works as written.',
  '* Use `bash` for POSIX-style work and for any script that assumes a POSIX shell.',
  '* `pwsh` stays available for Windows-native work: cmdlets, the registry, COM and .NET.',
  '* `bash` receives Windows paths. Quote them (`"C:\\Program Files\\..."`) and prefer paths relative to the session working directory.',
  '* Each `bash` call runs a fresh shell; pass `workdir` instead of using `cd`.'
].join('\n')

const PERSISTENT_TEXT = [
  'A persistent native Bash terminal is mounted for this agent, backed by Microsoft Coreutils utilities on PATH, so the persistent Bash tool and `terminal_open` with backendType `coreutils-bash` keep working directory and variables across calls.',
  '* Use it for POSIX-style work that needs state between calls; `pwsh` stays available for Windows-native work.',
  '* Paths are Windows paths; quote them and prefer paths relative to the session working directory.'
].join('\n')

const BOTH_TEXT = `${ONE_SHOT_TEXT}\n${PERSISTENT_TEXT}`

const RETIREMENT = 'The native Coreutils Bash executor is no longer mounted; its guidance no longer applies.'

/** The mounted one-shot executor is this bundle's Coreutils executor, and its runtime resolves. */
function oneShotAvailable(ctx) {
  const shell = ctx.get('shell')
  // `runtime()` exists only on dsh-coreutils-bash/executor; upstream bash-local has no such seam.
  if (shell === undefined || typeof shell.runtime !== 'function') return false
  try {
    const program = shell.program
    return program?.dialect === 'bash' && typeof program.executable === 'string' && program.executable.length > 0
  } catch {
    // A missing Bash or an incomplete Coreutils directory must not advertise a tool that cannot run.
    return false
  }
}

function persistentAvailable(ctx, backendType) {
  const terminals = ctx.get('terminals')
  if (terminals === undefined || typeof terminals.listBackends !== 'function') return false
  try {
    return terminals.listBackends().includes(backendType)
  } catch {
    return false
  }
}

export function apply(ctx, config = {}) {
  const settings = Config(config)
  const fallback = settings.oneShot && settings.persistent ? BOTH_TEXT
    : settings.oneShot ? ONE_SHOT_TEXT
      : settings.persistent ? PERSISTENT_TEXT
        : ''
  const text = settings.text ?? fallback
  if (text.trim().length === 0) return
  // Return the disposer so Cordis collects the registration as this fiber's effect.
  return ctx.systemPrompt.section({
    name: 'coreutils-bash:availability',
    order: settings.order ?? ctx.systemPrompt.getSectionOrder('TOOL_BASH') + 1,
    interpolate: false,
    text: () => {
      const oneShot = settings.oneShot && oneShotAvailable(ctx)
      const persistent = settings.persistent && persistentAvailable(ctx, settings.backendType)
      if (!oneShot && !persistent) return ''
      if (settings.text !== undefined) return settings.text
      return oneShot && persistent ? BOTH_TEXT : oneShot ? ONE_SHOT_TEXT : PERSISTENT_TEXT
    },
    retirement: RETIREMENT
  })
}

// The Loader resolves a plugin through `unwrapExports()`, which prefers `exports.default ?? exports`.
// A default export here would hand Cordis the bare `apply` function and silently drop `name`,
// `inject` and `Config`, so `ctx.systemPrompt` would throw "cannot get property ... without inject".
// Keep this module to named exports only, exactly like the official `dsh-persona` prompt plugin.
