import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { FileEntry, FileKind, PullRequest, RepoInfo, SessionRow, TimelineItem } from '../types'

const PANE = 'files'
const SESSIONS_PANE = 'sessions'
const TIMELINE_PANE = 'timeline'
const SESSION_STALE_MS = 30000
const SESSION_BEAT_MS = 10000
const MAX_FILES = 100
const files = atom({ plugin: 'better-cli', key: 'files' } as const, [], { shape: 'files-1' })

const sessions = atom({ plugin: 'better-cli', key: 'sessions' } as const, [], { shape: 'sessions-1' })
const live = atom({ plugin: 'better-cli', key: 'live' } as const, null, { shape: 'live-1' })
const last = atom({ plugin: 'better-cli', key: 'last' } as const, null, { shape: 'last-1' })
const timeline = atom({ plugin: 'better-cli', key: 'timeline' } as const, [], { shape: 'timeline-1' })
const chips = atom({ plugin: 'better-cli', key: 'chips' } as const, true, { shape: 'chips-1' })
const repo = atom({ plugin: 'better-cli', key: 'repo' } as const, null, { shape: 'repo-2' })

type NotifySettings = { isEnabled: boolean; minSeconds: number; isOnlyBlurred: boolean }
const DEFAULT_NOTIFY: NotifySettings = { isEnabled: true, minSeconds: 30, isOnlyBlurred: true }

async function loadNotify($: EngineInterface): Promise<NotifySettings> {
  const saved = (await $.store.get('notify')) as Partial<NotifySettings> | undefined
  return { ...DEFAULT_NOTIFY, ...saved }
}

async function shouldNotify($: EngineInterface, settings: NotifySettings): Promise<boolean> {
  if (!settings.isEnabled) {
    return false
  }
  if (!settings.isOnlyBlurred) {
    return true
  }
  const focus = (await $.state.get({ plugin: 'engine', key: 'focus' } as const)).value
  return focus !== 'focused'
}

const formatSeconds = (seconds: number): string => (seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`)

const FILE_TOOLS: Record<string, FileKind> = {
  Write: 'written',
  Edit: 'edited',
  MultiEdit: 'edited',
  NotebookEdit: 'edited',
  Read: 'read',
}

const SECTIONS: { title: string; kinds: FileKind[] }[] = [
  { title: 'Adjuntos por ti', kinds: ['attached'] },
  { title: 'Creados o editados por Claude', kinds: ['written', 'edited'] },
  { title: 'Leídos por Claude', kinds: ['read'] },
]

const PR_COLORS = { OPEN: '#3fb950', MERGED: '#a371f7', CLOSED: '#f85149', DRAFT: '#8b949e' }
const GRAY = '#8b949e'

const YELLOW = '#d29922'

type RawPr = Omit<PullRequest, 'checks'> & { statusCheckRollup: { conclusion?: string; status?: string; state?: string }[] | null }

const FAILED = ['FAILURE', 'TIMED_OUT', 'CANCELLED', 'ACTION_REQUIRED', 'ERROR']

const checksOf = (rollup: RawPr['statusCheckRollup']): PullRequest['checks'] => {
  if (rollup === null || rollup.length === 0) {
    return 'none'
  }
  if (rollup.some(c => FAILED.includes(c.conclusion ?? '') || FAILED.includes(c.state ?? ''))) {
    return 'fail'
  }
  if (rollup.some(c => (c.status !== undefined && c.status !== 'COMPLETED') || c.state === 'PENDING')) {
    return 'pending'
  }
  return 'pass'
}

const prStatus = (pr: PullRequest): { color: string; icon: string; label: string } => {
  if (pr.state === 'MERGED') return { color: PR_COLORS.MERGED, icon: '✔', label: 'mergeada' }
  if (pr.state === 'CLOSED') return { color: PR_COLORS.CLOSED, icon: '✘', label: 'cerrada' }
  if (pr.isDraft) return { color: PR_COLORS.DRAFT, icon: '◌', label: 'borrador' }
  if (pr.mergeable === 'CONFLICTING') return { color: PR_COLORS.CLOSED, icon: '⚠', label: 'conflictos' }
  if (pr.checks === 'fail') return { color: PR_COLORS.CLOSED, icon: '✗', label: 'CI falla' }
  if (pr.checks === 'pending') return { color: YELLOW, icon: '…', label: 'CI corriendo' }
  return { color: PR_COLORS.OPEN, icon: '●', label: pr.checks === 'pass' ? 'lista para merge' : 'abierta' }
}

const prColor = (pr: PullRequest): string => prStatus(pr).color

const sgr = (hex: string): string => {
  const n = parseInt(hex.slice(1), 16)
  return `\x1b[38;2;${(n >> 16) & 255};${(n >> 8) & 255};${n & 255}m`
}

const TAGS: Record<FileKind, string> = { attached: 'adj', read: 'leído', written: 'nuevo', edited: 'editado' }

async function safe(fn: () => Promise<unknown>) {
  try {
    await fn()
  } catch {
    return
  }
}

async function refreshRepo($: EngineInterface) {
  await safe(() => refreshRepoUnsafe($))
}

async function refreshRepoUnsafe($: EngineInterface) {
  const cwd = await $.session.cwd()
  const branchRun = await $.process.run(['git', 'rev-parse', '--abbrev-ref', 'HEAD'])
  if (branchRun.exitCode !== 0) {
    await update($, repo, () => null)
    return
  }
  const branch = branchRun.stdout.trim()
  const stat = await $.process.run(['git', 'diff', '--shortstat', 'HEAD'])
  const added = Number(/(\d+) insertion/.exec(stat.stdout)?.[1] ?? 0)
  const removed = Number(/(\d+) deletion/.exec(stat.stdout)?.[1] ?? 0)
  let prs: PullRequest[] = []
  let hasGh = false
  if (branch !== 'HEAD') {
    const listed = await $.process
      .run(['gh', 'pr', 'list', '--head', branch, '--state', 'all', '--limit', '5', '--json', 'number,title,state,isDraft,url,mergeable,statusCheckRollup'])
      .catch(() => null)
    if (listed !== null && listed.exitCode === 0) {
      hasGh = true
      prs = (JSON.parse(listed.stdout) as RawPr[]).map(({ statusCheckRollup, ...pr }) => ({ ...pr, checks: checksOf(statusCheckRollup) }))
    }
  }
  const info: RepoInfo = { folder: cwd.split('/').pop() ?? cwd, branch, added, removed, prs, hasGh }
  await update($, repo, () => info)
}

let isBusy = false
let turnStartedAt = 0
let turnTools = 0
let costBase = 0
let liveCost = 0
let tickCount = 0
let sessionStartedAt = 0
let turnTimer: { cancel: () => void } | null = null

const RISKS: { re: RegExp; label: string }[] = [
  { re: /\brm\s+(-[a-z]*r[a-z]*f|-[a-z]*f[a-z]*r|--recursive)/i, label: 'rm -rf' },
  { re: /\bgit\s+push\b.*(--force|\s-f\b)/i, label: 'push --force' },
  { re: /\bgit\s+reset\s+--hard/i, label: 'reset --hard' },
  { re: /\bgit\s+clean\s+-[a-z]*f/i, label: 'git clean -f' },
  { re: /\bdrop\s+(table|database|schema)\b/i, label: 'DROP' },
  { re: /\btruncate\s+table\b/i, label: 'TRUNCATE' },
  { re: /\bmkfs\b|\bdd\s+if=/i, label: 'disco' },
  { re: /\bchmod\s+-R\s+777/i, label: 'chmod 777' },
]

const riskOf = (command: string): string | null => RISKS.find(r => r.re.test(command))?.label ?? null

const TOOL_STYLE: Record<string, { icon: string; color: string }> = {
  Bash: { icon: '▶', color: '#58a6ff' },
  Read: { icon: '◉', color: '#8b949e' },
  Edit: { icon: '✎', color: '#d29922' },
  MultiEdit: { icon: '✎', color: '#d29922' },
  Write: { icon: '✚', color: '#3fb950' },
  NotebookEdit: { icon: '✎', color: '#d29922' },
  Grep: { icon: '⌕', color: '#39c5cf' },
  Glob: { icon: '⌕', color: '#39c5cf' },
  WebFetch: { icon: '☁', color: '#39c5cf' },
  WebSearch: { icon: '☁', color: '#39c5cf' },
  Agent: { icon: '◈', color: '#a371f7' },
}
const DEFAULT_STYLE = { icon: '•', color: '#8b949e' }

async function currentCost($: EngineInterface): Promise<number> {
  try {
    return (await $.session.usage()).cost?.usd ?? 0
  } catch {
    return 0
  }
}

async function addTimeline($: EngineInterface, icon: string, text: string) {
  const now = await $.clock.now()
  const at = `+${Math.round((now - sessionStartedAt) / 60000)}m`
  await update($, timeline, list => [...list, { at, icon, text }].slice(-60))
}

async function tickTurn($: EngineInterface) {
  const now = await $.clock.now()
  tickCount += 1
  if (tickCount % 3 === 1) {
    liveCost = Math.max(0, (await currentCost($)) - costBase)
  }
  await update($, live, () => ({ seconds: Math.round((now - turnStartedAt) / 1000), tools: turnTools, cost: liveCost }))
}

async function beginTurn($: EngineInterface) {
  turnStartedAt = await $.clock.now()
  turnTools = 0
  tickCount = 0
  liveCost = 0
  costBase = await currentCost($)
  await update($, last, () => null)
  turnTimer?.cancel()
  turnTimer = $.clock.every(1000, () => {
    void tickTurn($)
  })
  void tickTurn($)
}

async function finishTurn($: EngineInterface, seconds: number) {
  turnTimer?.cancel()
  turnTimer = null
  const cost = Math.max(0, (await currentCost($)) - costBase)
  await update($, live, () => null)
  await update($, last, () => ({ seconds, tools: turnTools, cost }))
  await addTimeline($, '✔', `Turno ${formatSeconds(seconds)} · ${turnTools} tools · $${cost.toFixed(2)}`)
}

let myId = ''

type SessionRows = Record<string, SessionRow>

async function publishSelf($: EngineInterface) {
  const id = await $.session.id()
  myId = id
  const mascot = (await $.state.get({ plugin: 'session-mascot', key: 'mascot' } as const)).value
  const info = (await $.state.get({ plugin: 'better-cli', key: 'repo' } as const)).value
  const folder = (await $.session.cwd()).split('/').pop() ?? ''
  for (let attempt = 0; attempt < 5; attempt++) {
    const now = await $.clock.now()
    const held = await $.store.get('sessions', { isVersioned: true })
    const rows: SessionRows = { ...((held.value as SessionRows | undefined) ?? {}) }
    for (const key of Object.keys(rows)) {
      if (now - rows[key].at > SESSION_STALE_MS) {
        delete rows[key]
      }
    }
    rows[id] = { id, name: mascot?.name ?? '', color: mascot?.color ?? '#8b949e', branch: info?.branch ?? '', folder, status: isBusy ? 'busy' : 'idle', at: now }
    const written = await $.store.set('sessions', rows, { ifVersion: held.version })
    if (written.isSet) {
      await update($, sessions, () => Object.values(rows).sort((a, b) => `${a.folder}${a.id}`.localeCompare(`${b.folder}${b.id}`)))
      return
    }
  }
}

async function unpublishSelf($: EngineInterface) {
  const id = await $.session.id()
  const held = await $.store.get('sessions', { isVersioned: true })
  const rows: SessionRows = { ...((held.value as SessionRows | undefined) ?? {}) }
  delete rows[id]
  await $.store.set('sessions', rows, { ifVersion: held.version })
}

async function remember($: EngineInterface, path: string, kind: FileKind) {
  if (kind === 'written' || kind === 'edited') {
    await addTimeline($, kind === 'written' ? '✚' : '✎', `${kind === 'written' ? 'Creó' : 'Editó'} ${path.split('/').pop()}`)
  }
  await update($, files, list => [...list.filter(one => !(one.path === path && one.kind === kind)), { path, kind }].slice(-MAX_FILES))
}

const shorten = (path: string, width: number): string => (path.length <= width ? path : `…${path.slice(path.length - width + 1)}`)

export const register: Register = on => {
  let pasted = 0
  let refresher: { cancel: () => void } | null = null
  let beat: { cancel: () => void } | null = null

  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'notify',
      description: 'Notifications: on, off, <seconds>, blurred, always',
      argumentHint: '[on|off|segundos|blurred|always]',
    })
    await $.command.register({ name: 'files', description: 'Show or hide the side pane with attached and generated files' })
    await $.command.register({ name: 'sessions', description: 'Show or hide the pane with every open session' })
    sessionStartedAt = await $.clock.now()
    await $.command.register({ name: 'timeline', description: 'Show or hide the session timeline pane' })
    await $.command.register({ name: 'chips', description: 'Tool chips under each tool call: on or off', argumentHint: '[on|off]' })
    const savedChips = await $.store.get('chips')
    if (typeof savedChips === 'boolean') {
      await update($, chips, () => savedChips)
    }
    void publishSelf($)
    beat?.cancel()
    beat = $.clock.every(SESSION_BEAT_MS, () => {
      void publishSelf($)
    })
    void refreshRepo($)
    refresher?.cancel()
    refresher = $.clock.every(60000, () => {
      void refreshRepo($)
    })
    return next(e)
  })

  on('session.end', async ($, e, next) => {
    refresher?.cancel()
    beat?.cancel()
    turnTimer?.cancel()
    await unpublishSelf($)
    return next(e)
  })

  on('command.run', { command: 'files' }, async $ => {
    void refreshRepo($)
    const isOpen = (await $.ui.panes()).some(pane => pane.id === PANE)
    if (isOpen) {
      await $.ui.close({ id: PANE })
      return { text: 'Panel de archivos cerrado.' }
    }
    const opened = await $.ui.open({ id: PANE, title: 'Archivos', columns: 42 })
    return { text: opened.isPlaced ? 'Panel de archivos abierto.' : 'No hay espacio para el panel: la terminal necesita al menos 110 columnas.' }
  })

  on('command.run', { command: 'timeline' }, async $ => {
    const isOpen = (await $.ui.panes()).some(pane => pane.id === TIMELINE_PANE)
    if (isOpen) {
      await $.ui.close({ id: TIMELINE_PANE })
      return { text: 'Línea de tiempo cerrada.' }
    }
    const opened = await $.ui.open({ id: TIMELINE_PANE, title: 'Línea de tiempo', columns: 42 })
    return { text: opened.isPlaced ? 'Línea de tiempo abierta.' : 'No hay espacio para el panel: la terminal necesita al menos 110 columnas.' }
  })

  on('command.run', { command: 'chips' }, async ($, e) => {
    const arg = e.args.trim().toLowerCase()
    if (arg !== 'on' && arg !== 'off' && arg !== '') {
      return { text: 'Uso: /chips [on|off]' }
    }
    const isOn = arg === '' ? !(await read($, chips)) : arg === 'on'
    await update($, chips, () => isOn)
    await $.store.set('chips', isOn)
    return { text: `Chips de herramientas ${isOn ? 'activados' : 'desactivados'}.` }
  })

  on('command.run', { command: 'sessions' }, async $ => {
    void publishSelf($)
    const isOpen = (await $.ui.panes()).some(pane => pane.id === SESSIONS_PANE)
    if (isOpen) {
      await $.ui.close({ id: SESSIONS_PANE })
      return { text: 'Panel de sesiones cerrado.' }
    }
    const opened = await $.ui.open({ id: SESSIONS_PANE, title: 'Sesiones', columns: 42 })
    return { text: opened.isPlaced ? 'Panel de sesiones abierto.' : 'No hay espacio para el panel: la terminal necesita al menos 110 columnas.' }
  })

  on('command.run', { command: 'notify' }, async ($, e) => {
    const arg = e.args.trim().toLowerCase()
    const settings = await loadNotify($)
    if (arg === 'on' || arg === 'off') {
      settings.isEnabled = arg === 'on'
    } else if (arg === 'blurred' || arg === 'always') {
      settings.isOnlyBlurred = arg === 'blurred'
    } else if (/^\d+$/.test(arg)) {
      settings.minSeconds = Number(arg)
    } else if (arg !== '') {
      return { text: 'Uso: /notify [on|off|segundos|blurred|always]' }
    }
    await $.store.set('notify', settings)
    const when = settings.isOnlyBlurred ? 'solo con la terminal en segundo plano' : 'siempre'
    return { text: `Notificaciones ${settings.isEnabled ? 'activadas' : 'desactivadas'}: turnos de más de ${settings.minSeconds}s, ${when}.` }
  })

  on('turn.complete', async ($, e, next) => {
    await safe(async () => {
      void refreshRepo($)
      isBusy = false
      void publishSelf($)
      const isMainLoop = e.agentId === undefined
      if (isMainLoop) {
        await finishTurn($, Math.round(e.durationMs / 1000))
      }
      const settings = await loadNotify($)
      const seconds = Math.round(e.durationMs / 1000)
      const isFailure = e.reason === 'error' || e.reason === 'refusal'
      if (isMainLoop && !e.isAborted && (isFailure || seconds >= settings.minSeconds) && (await shouldNotify($, settings))) {
        const folder = (await $.session.cwd()).split('/').pop() ?? ''
        const text = isFailure ? `El turno falló (${formatSeconds(seconds)}) · ${folder}` : `Turno terminado en ${formatSeconds(seconds)} · ${folder}`
        void $.ui.notify(text, { title: 'Claude Code' })
      }
    })
    return next(e)
  })

  on('session.receive', async ($, e, next) => {
    await safe(async () => {
      const isPeer = e.origin.kind === 'peer' || e.origin.kind === 'peer-send-message'
      if (e.agentId === undefined && isPeer && (await shouldNotify($, await loadNotify($)))) {
        const folder = (await $.session.cwd()).split('/').pop() ?? ''
        void $.ui.notify(`Otra sesión te escribió · ${folder}`, { title: 'Claude Code' })
      }
    })
    return next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    if (e.command === undefined) {
      await safe(async () => {
        const wasBusy = isBusy
        isBusy = true
        void publishSelf($)
        if (!wasBusy) {
          void beginTurn($)
        }
        await addTimeline($, '›', 'Prompt enviado')
        for (const attachment of e.attachments ?? []) {
          pasted += attachment.filename === undefined ? 1 : 0
          await remember($, attachment.filename ?? `[${attachment.type} ${pasted}]`, 'attached')
        }
        for (const mention of e.text.matchAll(/(?:^|\s)@([\w~./-]+\.\w+)/g)) {
          await remember($, mention[1], 'attached')
        }
      })
    }
    return next(e)
  })

  on('tool.call', async ($, e, next) => {
    const command = e.tool === 'Bash' ? (e as unknown as { command?: string }).command : undefined
    await safe(async () => {
      if (e.agentId === undefined) {
        turnTools += 1
      }
      const risk = typeof command === 'string' ? riskOf(command) : null
      if (risk !== null) {
        $.ui.toast(`⚠ Comando riesgoso: ${risk}`)
        await addTimeline($, '⚠', `Comando riesgoso: ${risk}`)
      }
    })
    const ran = await next(e)
    await safe(async () => {
      if (typeof command === 'string') {
        const label = /\bgit\s+commit\b/.test(command) ? 'Commit' : /\bgit\s+push\b/.test(command) ? 'Push' : /\b(test|jest|vitest|pytest)\b/.test(command) ? 'Tests' : null
        if (label !== null) {
          await addTimeline($, '▶', `${label} ejecutado`)
        }
      }
      const kind = FILE_TOOLS[e.tool]
      if (kind !== undefined) {
        const input = e as unknown as { file_path?: string; notebook_path?: string }
        const path = input.file_path ?? input.notebook_path
        if (typeof path === 'string') {
          await remember($, path, kind)
        }
      }
    })
    return ran
  })

  on('ui.render', { component: 'StatusLine' }, async ($, e, next) => {
    const info = await read($, repo)
    const running = await read($, live)
    const finished = await read($, last)
    const parts: string[] = []
    if (running !== null) {
      const cells = 6
      const at = running.seconds % (cells + 2)
      const bar = Array.from({ length: cells }, (_, i) => (i >= at - 2 && i < at ? '▰' : '▱')).join('')
      const clock = `${Math.floor(running.seconds / 60)}:${String(running.seconds % 60).padStart(2, '0')}`
      parts.push(`${sgr(YELLOW)}◐ ${bar} ${clock} · ${running.tools} tools · $${running.cost.toFixed(2)}\x1b[0m`)
    } else if (finished !== null) {
      parts.push(`${sgr(PR_COLORS.OPEN)}✔ ${formatSeconds(finished.seconds)} · ${finished.tools} tools · $${finished.cost.toFixed(2)}\x1b[0m`)
    }
    if (info !== null && info.branch !== 'HEAD') {
      const pr = info.prs.find(one => one.state === 'OPEN') ?? info.prs[0]
      const status = pr === undefined ? { color: GRAY, icon: '', label: '' } : prStatus(pr)
      const branch = info.branch.length > 32 ? `…${info.branch.slice(-31)}` : info.branch
      const detail = pr === undefined ? '' : ` ${status.icon} #${pr.number} ${status.label}`
      parts.push(`${sgr(status.color)}⎇ ${branch}${detail}\x1b[0m`)
    }
    if (parts.length === 0) {
      return next(e)
    }
    const text = e.props.text
    const segment = parts.join(' · ')
    return next({ ...e, props: { ...e.props, text: text === null || text === '' ? segment : `${segment} · ${text}` } })
  })

  on('ui.render', { component: 'ToolUse' }, async ($, e, next) => {
    if (!(await read($, chips))) {
      return next(e)
    }
    const row = await next(e)
    const { Box, Text } = $.ui.resolve(e)
    const style = TOOL_STYLE[e.props.tool] ?? DEFAULT_STYLE
    const input = e.props.input as { command?: unknown } | null
    const risk = e.props.tool === 'Bash' && typeof input?.command === 'string' ? riskOf(input.command) : null
    const state = e.props.isRunning
      ? { icon: '◐', color: YELLOW }
      : e.props.isErrored
        ? { icon: '✘', color: PR_COLORS.CLOSED }
        : e.props.isInterrupted
          ? { icon: '⊘', color: GRAY }
          : { icon: '✓', color: PR_COLORS.OPEN }
    return (
      <Box flexDirection="column">
        {row}
        <Text color={style.color}>
          {`  ${style.icon} ${e.props.tool} `}
          <Text color={state.color}>{state.icon}</Text>
          {risk !== null && <Text color={PR_COLORS.CLOSED} bold>{` ⚠ ${risk}`}</Text>}
        </Text>
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: TIMELINE_PANE }, async ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    const items = await read($, timeline)
    const width = Math.max(12, (e.props.bodyColumns ?? 30) - 10)
    if (items.length === 0) {
      return <Text dimColor>Aún no hay hitos en esta sesión.</Text>
    }
    return (
      <Box flexDirection="column">
        <Text bold>Línea de tiempo</Text>
        {items.slice().reverse().map((item: TimelineItem, i: number) => (
          <Text key={i}>
            <Text dimColor>{`${item.at.padStart(5)} `}</Text>
            <Text color={item.icon === '⚠' ? PR_COLORS.CLOSED : item.icon === '✔' ? PR_COLORS.OPEN : undefined}>{`${item.icon} `}</Text>
            {shorten(item.text, width)}
          </Text>
        ))}
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: SESSIONS_PANE }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    const rows = await read($, sessions)
    const width = Math.max(12, (e.props.bodyColumns ?? 30) - 8)

    if (rows.length === 0) {
      return <Text dimColor>Sin sesiones activas.</Text>
    }

    return (
      <Box flexDirection="column">
        <Text bold>{`Sesiones abiertas (${rows.length})`}</Text>
        {rows.map(row => {
          const label = row.name === '' || row.name === row.id ? row.folder : row.name
          const isMine = row.id === myId
          return (
            <Box key={row.id} flexDirection="column" marginTop={1}>
              <Box flexDirection="row">
                <Text color={row.color}>{isMine ? '▸ ● ' : '  ● '}</Text>
                <Button
                  label={shorten(label, width)}
                  onPress={() => {
                    void $.ui.copy({ text: `claude --resume ${row.id}`, surface: e.surface })
                    $.ui.toast('Comando de resume copiado')
                  }}
                />
              </Box>
              <Text color={row.status === 'busy' ? YELLOW : GRAY}>{`    ${row.status === 'busy' ? '◐ pensando' : '○ libre'}`}</Text>
              <Text dimColor>{`    ${shorten(`⎇ ${row.branch || '—'} · ${row.folder}`, width)}`}</Text>
            </Box>
          )
        })}
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    const list = await read($, files)
    const info = await read($, repo)
    const width = Math.max(12, (e.props.bodyColumns ?? 30) - 10)
    const lastPr = info?.prs.find(one => one.state === 'OPEN') ?? info?.prs[0]
    const branchColor = lastPr === undefined ? GRAY : prColor(lastPr)

    return (
      <Box flexDirection="column">
        {info !== null && (
          <Box flexDirection="column" marginBottom={1}>
            <Text bold>Entorno</Text>
            <Text>{`▣ ${shorten(info.folder, width)}`}</Text>
            <Text color={branchColor}>{`⎇ ${shorten(info.branch, width)}`}</Text>
          </Box>
        )}
        {info !== null && (
          <Box flexDirection="column" marginBottom={1}>
            <Text bold>Cambios</Text>
            <Text>
              <Text color={PR_COLORS.OPEN}>{`+${info.added}`}</Text>
              {' '}
              <Text color={PR_COLORS.CLOSED}>{`−${info.removed}`}</Text>
            </Text>
            {info.prs.map(pr => (
              <Box key={`pr:${pr.number}`} flexDirection="row">
                <Text color={prColor(pr)}>{'⎇ '}</Text>
                <Button
                  label={`${shorten(pr.title, width)} #${pr.number}`}
                  onPress={() => {
                    void $.ui.copy({ text: pr.url, surface: e.surface })
                    $.ui.toast('URL del PR copiada')
                  }}
                />
              </Box>
            ))}
            {!info.hasGh && <Text dimColor>Sin PRs: gh no responde.</Text>}
          </Box>
        )}
        <Button key="refresh" label="↻ Actualizar" onPress={() => refreshRepo($)} />
        {list.length === 0 && <Text dimColor>Aún no hay archivos en esta sesión.</Text>}
        {SECTIONS.map(section => {
          const rows: FileEntry[] = list.filter(one => section.kinds.includes(one.kind)).reverse()
          if (rows.length === 0) {
            return null
          }
          return (
            <Box key={section.title} flexDirection="column" marginBottom={1}>
              <Text bold>{section.title}</Text>
              {rows.map(one => (
                <Button
                  key={`${one.kind}:${one.path}`}
                  label={`${TAGS[one.kind]} ${shorten(one.path, width)}`}
                  onPress={() => {
                    void $.ui.copy({ text: one.path, surface: e.surface })
                    $.ui.toast('Ruta copiada')
                  }}
                />
              ))}
            </Box>
          )
        })}
      </Box>
    )
  })
}
