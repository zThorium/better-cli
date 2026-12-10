import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import { GRAY, PR_COLORS, YELLOW, checkItems, checksOf, parseNumstat, prStatus, riskOf, sgr } from './logic'
import type { RawChecks } from './logic'
import type { CheckItem, ChangeItem, FileEntry, FileKind, PaneTab, PullRequest, RepoInfo, SessionRow, TimelineItem } from '../types'

const PANE = 'files'
const SESSIONS_PANE = 'sessions'
const TIMELINE_PANE = 'timeline'
const SESSION_STALE_MS = 30000
const SESSION_BEAT_MS = 10000
const MAX_FILES = 100
const files = atom({ plugin: 'better-cli', key: 'files' } as const, [], { shape: 'files-1' })

const sessions = atom({ plugin: 'better-cli', key: 'sessions' } as const, [], { shape: 'sessions-4' })
const live = atom({ plugin: 'better-cli', key: 'live' } as const, null, { shape: 'live-1' })
const last = atom({ plugin: 'better-cli', key: 'last' } as const, null, { shape: 'last-1' })
const timeline = atom({ plugin: 'better-cli', key: 'timeline' } as const, [], { shape: 'timeline-1' })
const chips = atom({ plugin: 'better-cli', key: 'chips' } as const, true, { shape: 'chips-1' })
const repo = atom({ plugin: 'better-cli', key: 'repo' } as const, null, { shape: 'repo-3' })
const armed = atom({ plugin: 'better-cli', key: 'armed' } as const, false, { shape: 'armed-1' })
const tab = atom({ plugin: 'better-cli', key: 'tab' } as const, 'files', { shape: 'tab-1' })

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

const SECTIONS: { title: () => string; kinds: FileKind[]; color: string }[] = [
  { title: () => t().attached, kinds: ['attached'], color: '#58a6ff' },
  { title: () => t().changed, kinds: ['written', 'edited'], color: '#3fb950' },
  { title: () => t().read, kinds: ['read'], color: '#8b949e' },
]

const KIND_STYLE: Record<FileKind, { icon: string; color: string }> = {
  attached: { icon: '◆', color: '#58a6ff' },
  written: { icon: '✚', color: '#3fb950' },
  edited: { icon: '✎', color: '#d29922' },
  read: { icon: '◉', color: '#8b949e' },
}

const EXT_COLORS: Record<string, string> = {
  ts: '#58a6ff', tsx: '#58a6ff', js: '#d29922', jsx: '#d29922', mjs: '#d29922', json: '#ff9b54', md: '#39c5cf', mdx: '#39c5cf',
  py: '#3fb950', css: '#ff5fa2', scss: '#ff5fa2', html: '#f85149', sh: '#7ee787', yml: '#a371f7', yaml: '#a371f7',
  go: '#39c5cf', rs: '#ff9b54', java: '#f85149', sql: '#d2a8ff', env: '#f85149', lock: '#6e7681', png: '#d2a8ff', svg: '#d2a8ff',
}

const splitPath = (path: string): { dir: string; base: string } => {
  const cut = path.lastIndexOf('/')
  return cut < 0 ? { dir: '', base: path } : { dir: path.slice(0, cut + 1), base: path.slice(cut + 1) }
}

const nameColor = (base: string): string => EXT_COLORS[base.split('.').pop()?.toLowerCase() ?? ''] ?? '#e6edf3'

type RawPr = Omit<PullRequest, 'checks'> & { statusCheckRollup: RawChecks }

type Lang = 'en' | 'es'
let lang: Lang = 'en'

const TEXT = {
  en: {
    createPr: 'Create PR',
    confirmPr: 'Click again to create the PR',
    prCreated: 'PR created',
    prFailed: 'Could not create the PR (is the branch pushed and gh signed in?)',
    filesChanged: (n: number) => `${n} files changed`,
    prStates: { OPEN: 'Open', MERGED: 'Merged', CLOSED: 'Closed', DRAFT: 'Draft' } as Record<string, string>,
    panesClosed: 'better-cli: all panes closed',
    ev: { started: 'Session started', interrupted: 'Turn interrupted', failedTurn: 'Turn ended with an error', peerGot: 'Message from another session', peerSent: 'Message sent to another session', toolFailed: (tool: string) => `${tool} failed`, subagent: (what: string) => `Subagent: ${what}`, branch: (name: string) => `Switched to branch ${name}`, pr: (n: number, state: string) => `PR #${n} is now ${state}`, web: (what: string) => `Web: ${what}` },
    timelineEmpty: 'Commits, tests, edited files, alerts and permissions will show up here.',
    tabFiles: 'Files',
    tabChanges: 'Changes',
    tabChecks: 'Checks',
    noChanges: 'No changes in the working tree.',
    noChecks: 'No checks: open a PR or run gh auth login.',
    newFile: 'new',
    checksSummary: (ok: number, total: number) => `${ok}/${total} passing`,
    attached: 'Attached by you',
    changed: 'Created or edited by Claude',
    read: 'Read by Claude',
    tagAttached: 'att',
    tagRead: 'read',
    tagWritten: 'new',
    tagEdited: 'edited',
    merged: 'merged',
    closed: 'closed',
    draft: 'draft',
    conflicts: 'conflicts',
    ciFail: 'CI failing',
    ciRunning: 'CI running',
    ready: 'ready to merge',
    open: 'open',
    environment: 'Environment',
    changes: 'Changes',
    noPrs: 'No PRs: gh does not answer.',
    refresh: '↻ Refresh',
    noFiles: 'No files in this session yet.',
    timelineTitle: 'Timeline',
    noEvents: 'No events in this session yet.',
    sessionsTitle: (n: number) => `Open sessions (${n})`,
    noSessions: 'No active sessions.',
    thinking: '◐ thinking',
    idle: '○ idle',
    resumeCopied: 'Resume command copied',
    prCopied: 'PR URL copied',
    pathCopied: 'Path copied',
    filesOpened: 'Files pane opened.',
    filesClosed: 'Files pane closed.',
    timelineOpened: 'Timeline opened.',
    timelineClosed: 'Timeline closed.',
    sessionsOpened: 'Sessions pane opened.',
    sessionsClosed: 'Sessions pane closed.',
    noRoom: 'No room for the pane: the terminal needs at least 110 columns.',
    helpText: 'better-cli commands: /files (files, changes, checks) · /sessions (every open terminal) · /timeline · /notify · /chips · /bc-lang · /mascot-color · /mascot-card · /rename <name> gives this session its color',
    welcomeTip: 'better-cli: /rename <name> gives this session a color · /better-cli lists every command · /bc-close closes all panes',
    waitingLabel: (what: string) => `⏸ waiting: ${what}`,
    waitingKinds: { 'permission prompt': 'permission', 'input needed': 'your input', 'dialog open': 'a dialog', 'goal proposal': 'a goal', 'sandbox request': 'sandbox', 'worker request': 'a worker' } as Record<string, string>,
    waitingNotify: (what: string, f: string) => `Claude is waiting for ${what} · ${f}`,
    chipsUsage: 'Usage: /chips [on|off]',
    chipsState: (on: boolean) => `Tool chips ${on ? 'on' : 'off'}.`,
    notifyUsage: 'Usage: /notify [on|off|seconds|blurred|always]',
    notifyState: (on: boolean, min: number, blurred: boolean) => `Notifications ${on ? 'on' : 'off'}: turns longer than ${min}s, ${blurred ? 'only when the terminal is in the background' : 'always'}.`,
    turnFailed: (d: string, f: string) => `Turn failed (${d}) · ${f}`,
    turnDone: (d: string, f: string) => `Turn finished in ${d} · ${f}`,
    peerWrote: (f: string) => `Another session wrote to you · ${f}`,
    promptSent: 'Prompt sent',
    risky: (r: string) => `Risky command: ${r}`,
    ran: (what: string) => `${what} ran`,
    commit: 'Commit',
    push: 'Push',
    tests: 'Tests',
    created: 'Created',
    edited: 'Edited',
    turnSummary: (d: string, tools: number, cost: string) => `Turn ${d} · ${tools} tools · $${cost}`,
    langSet: (l: string) => `Language set to ${l}.`,
    langUsage: 'Usage: /bc-lang [en|es]',
    filesPaneTitle: 'Files',
    sessionsPaneTitle: 'Sessions',
  },
  es: {
    createPr: 'Crear PR',
    confirmPr: 'Haz clic otra vez para crear el PR',
    prCreated: 'PR creado',
    prFailed: 'No se pudo crear el PR (¿la rama está subida y gh con sesión?)',
    filesChanged: (n: number) => `${n} archivos cambiados`,
    prStates: { OPEN: 'Abierto', MERGED: 'Mergeado', CLOSED: 'Cerrado', DRAFT: 'Borrador' } as Record<string, string>,
    panesClosed: 'better-cli: todos los paneles cerrados',
    ev: { started: 'Sesión iniciada', interrupted: 'Turno interrumpido', failedTurn: 'Turno terminó con error', peerGot: 'Mensaje de otra sesión', peerSent: 'Mensaje enviado a otra sesión', toolFailed: (tool: string) => `Falló ${tool}`, subagent: (what: string) => `Subagente: ${what}`, branch: (name: string) => `Cambió a la rama ${name}`, pr: (n: number, state: string) => `El PR #${n} ahora está ${state}`, web: (what: string) => `Web: ${what}` },
    timelineEmpty: 'Aquí aparecerán commits, tests, archivos editados, alertas y permisos.',
    tabFiles: 'Archivos',
    tabChanges: 'Cambios',
    tabChecks: 'Checks',
    noChanges: 'No hay cambios en el árbol de trabajo.',
    noChecks: 'Sin checks: abre un PR o ejecuta gh auth login.',
    newFile: 'nuevo',
    checksSummary: (ok: number, total: number) => `${ok}/${total} pasando`,
    attached: 'Adjuntos por ti',
    changed: 'Creados o editados por Claude',
    read: 'Leídos por Claude',
    tagAttached: 'adj',
    tagRead: 'leído',
    tagWritten: 'nuevo',
    tagEdited: 'editado',
    merged: 'mergeada',
    closed: 'cerrada',
    draft: 'borrador',
    conflicts: 'conflictos',
    ciFail: 'CI falla',
    ciRunning: 'CI corriendo',
    ready: 'lista para merge',
    open: 'abierta',
    environment: 'Entorno',
    changes: 'Cambios',
    noPrs: 'Sin PRs: gh no responde.',
    refresh: '↻ Actualizar',
    noFiles: 'Aún no hay archivos en esta sesión.',
    timelineTitle: 'Línea de tiempo',
    noEvents: 'Aún no hay hitos en esta sesión.',
    sessionsTitle: (n: number) => `Sesiones abiertas (${n})`,
    noSessions: 'Sin sesiones activas.',
    thinking: '◐ pensando',
    idle: '○ libre',
    resumeCopied: 'Comando de resume copiado',
    prCopied: 'URL del PR copiada',
    pathCopied: 'Ruta copiada',
    filesOpened: 'Panel de archivos abierto.',
    filesClosed: 'Panel de archivos cerrado.',
    timelineOpened: 'Línea de tiempo abierta.',
    timelineClosed: 'Línea de tiempo cerrada.',
    sessionsOpened: 'Panel de sesiones abierto.',
    sessionsClosed: 'Panel de sesiones cerrado.',
    noRoom: 'No hay espacio para el panel: la terminal necesita al menos 110 columnas.',
    helpText: 'Comandos de better-cli: /files (archivos, cambios, checks) · /sessions (todas las terminales) · /timeline · /notify · /chips · /bc-lang · /mascot-color · /mascot-card · /rename <nombre> le da su color a esta sesión',
    welcomeTip: 'better-cli: /rename <nombre> le da un color a esta sesión · /better-cli lista todos los comandos',
    waitingLabel: (what: string) => `⏸ esperando: ${what}`,
    waitingKinds: { 'permission prompt': 'permiso', 'input needed': 'tu respuesta', 'dialog open': 'un diálogo', 'goal proposal': 'una meta', 'sandbox request': 'sandbox', 'worker request': 'un worker' } as Record<string, string>,
    waitingNotify: (what: string, f: string) => `Claude espera ${what} · ${f}`,
    chipsUsage: 'Uso: /chips [on|off]',
    chipsState: (on: boolean) => `Chips de herramientas ${on ? 'activados' : 'desactivados'}.`,
    notifyUsage: 'Uso: /notify [on|off|segundos|blurred|always]',
    notifyState: (on: boolean, min: number, blurred: boolean) => `Notificaciones ${on ? 'activadas' : 'desactivadas'}: turnos de más de ${min}s, ${blurred ? 'solo con la terminal en segundo plano' : 'siempre'}.`,
    turnFailed: (d: string, f: string) => `El turno falló (${d}) · ${f}`,
    turnDone: (d: string, f: string) => `Turno terminado en ${d} · ${f}`,
    peerWrote: (f: string) => `Otra sesión te escribió · ${f}`,
    promptSent: 'Prompt enviado',
    risky: (r: string) => `Comando riesgoso: ${r}`,
    ran: (what: string) => `${what} ejecutado`,
    commit: 'Commit',
    push: 'Push',
    tests: 'Tests',
    created: 'Creó',
    edited: 'Editó',
    turnSummary: (d: string, tools: number, cost: string) => `Turno ${d} · ${tools} tools · $${cost}`,
    langSet: (l: string) => `Idioma: ${l}.`,
    langUsage: 'Uso: /bc-lang [en|es]',
    filesPaneTitle: 'Archivos',
    sessionsPaneTitle: 'Sesiones',
  },
}

const t = () => TEXT[lang]

const tagOf = (kind: FileKind): string => ({ attached: t().tagAttached, read: t().tagRead, written: t().tagWritten, edited: t().tagEdited })[kind]

async function safe(fn: () => Promise<unknown>) {
  try {
    await fn()
  } catch {
    return
  }
}

async function refreshRepo($: EngineInterface, force = false) {
  await safe(() => refreshRepoUnsafe($, force))
}

const PR_CACHE_MS = 300000

async function refreshRepoUnsafe($: EngineInterface, force: boolean) {
  const cwd = await $.session.cwd()
  const branchRun = await $.process.run(['git', 'rev-parse', '--abbrev-ref', 'HEAD'])
  if (branchRun.exitCode !== 0) {
    await update($, repo, () => null)
    return
  }
  const branch = branchRun.stdout.trim()
  const numstat = await $.process.run(['git', 'diff', '--numstat', 'HEAD'])
  const untracked = await $.process.run(['git', 'ls-files', '--others', '--exclude-standard'])
  const tracked = parseNumstat(numstat.stdout)
  const fresh: ChangeItem[] = untracked.stdout
    .split('\n')
    .filter(line => line.trim() !== '')
    .slice(0, 20)
    .map(path => ({ path, added: 0, removed: 0, isNew: true }))
  const changes = [...tracked.sort((x, y) => y.added + y.removed - (x.added + x.removed)), ...fresh].slice(0, 40)
  const added = tracked.reduce((sum, c) => sum + c.added, 0)
  const removed = tracked.reduce((sum, c) => sum + c.removed, 0)
  let prs: PullRequest[] = []
  let hasGh = false
  let checks: CheckItem[] = []
  if (branch !== 'HEAD') {
    const cacheKey = `prs:${cwd}:${branch}`
    const now = await $.clock.now()
    const cached = (await $.store.get(cacheKey)) as { at: number; prs: PullRequest[]; hasGh: boolean; checks?: CheckItem[] } | undefined
    if (!force && cached !== undefined && now - cached.at < PR_CACHE_MS) {
      prs = cached.prs
      hasGh = cached.hasGh
      checks = cached.checks ?? []
    } else {
      const listed = await $.process
        .run(['gh', 'pr', 'list', '--head', branch, '--state', 'all', '--limit', '5', '--json', 'number,title,state,isDraft,url,mergeable,statusCheckRollup'])
        .catch(() => null)
      if (listed !== null && listed.exitCode === 0) {
        hasGh = true
        const raw = JSON.parse(listed.stdout) as RawPr[]
        prs = raw.map(({ statusCheckRollup, ...pr }) => ({ ...pr, checks: checksOf(statusCheckRollup) }))
        checks = checkItems((raw.find(one => one.state === 'OPEN') ?? raw[0])?.statusCheckRollup ?? null)
      }
      await $.store.set(cacheKey, { at: now, prs, hasGh, checks })
    }
  }
  const before = (await $.state.get({ plugin: 'better-cli', key: 'repo' } as const)).value as RepoInfo | null | undefined
  if (before !== null && before !== undefined && before.folder === cwd.split('/').pop()) {
    if (before.branch !== branch) {
      await addTimeline($, '⎇', t().ev.branch(branch))
    }
    for (const pr of prs) {
      const old = before.prs.find(one => one.number === pr.number)
      if (old !== undefined && old.state !== pr.state) {
        await addTimeline($, '⎇', t().ev.pr(pr.number, pr.state.toLowerCase()))
      }
    }
  }
  const info: RepoInfo = { folder: cwd.split('/').pop() ?? cwd, branch, added, removed, prs, hasGh, changes, checks }
  await update($, repo, () => info)
}

let isBusy = false
let engineStatus: 'busy' | 'waiting' | 'idle' = 'idle'
let waitingFor = ''
let turnStartedAt = 0
let turnTools = 0
let costBase = 0
let liveCost = 0
let tickCount = 0
let sessionStartedAt = 0
let turnTimer: { cancel: () => void } | null = null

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

const ICON_COLORS: Record<string, string> = { '⚠': '#f85149', '✘': '#f85149', '■': '#d29922', '✔': '#3fb950', '✚': '#3fb950', '✎': '#d29922', '▶': '#58a6ff', '⏸': '#ff9b54', '✉': '#ffd866', '⎇': '#a371f7', '◇': '#39c5cf', '●': '#8b949e' }
const TIMELINE_KEEP = 80
const TIMELINE_SESSIONS = 15

async function addTimeline($: EngineInterface, icon: string, text: string) {
  const now = await $.clock.now()
  const at = new Date(now).toTimeString().slice(0, 5)
  const list = [...(await read($, timeline)), { at, icon, text }].slice(-TIMELINE_KEEP)
  await update($, timeline, () => list)
  const id = await $.session.id()
  await $.store.set(`timeline:${id}`, list)
  const known = (((await $.store.get('timeline-ids')) as { id: string; at: number }[] | undefined) ?? []).filter(one => one.id !== id)
  const next = [...known, { id, at: now }].sort((x, y) => y.at - x.at)
  for (const old of next.slice(TIMELINE_SESSIONS)) {
    await $.store.delete(`timeline:${old.id}`)
  }
  await $.store.set('timeline-ids', next.slice(0, TIMELINE_SESSIONS))
}

async function restoreTimeline($: EngineInterface) {
  const id = await $.session.id()
  const saved = (await $.store.get(`timeline:${id}`)) as TimelineItem[] | undefined
  if (saved !== undefined && (await read($, timeline)).length === 0) {
    await update($, timeline, () => saved)
  }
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
  await addTimeline($, '✔', t().turnSummary(formatSeconds(seconds), turnTools, cost.toFixed(2)))
}

let myId = ''

type SessionRows = Record<string, SessionRow>

const MEMORY_SCRIPT = 'p=$PPID; for i in 1 2 3 4 5 6; do c=$(ps -o comm= -p $p); case "$c" in *claude*) ps -o rss= -p $p | tr -d " "; exit;; esac; p=$(ps -o ppid= -p $p | tr -d " "); [ -z "$p" ] && exit; done'
const MEMORY_REFRESH_MS = 30000
let memoryMb = 0
let memoryAt = 0

async function measureMemory($: EngineInterface) {
  const now = await $.clock.now()
  if (now - memoryAt < MEMORY_REFRESH_MS) {
    return
  }
  memoryAt = now
  const run = await $.process.run(['sh', '-c', MEMORY_SCRIPT]).catch(() => null)
  const kb = run !== null && run.exitCode === 0 ? Number(run.stdout.trim()) : 0
  memoryMb = Number.isFinite(kb) ? Math.round(kb / 1024) : 0
}

async function publishSelf($: EngineInterface) {
  await measureMemory($)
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
    const pr = info?.prs.find(one => one.state === 'OPEN') ?? info?.prs[0]
    const prInfo = pr === undefined ? null : { number: pr.number, icon: prStatus(pr).icon, color: prStatus(pr).color, kind: prStatus(pr).kind }
    rows[id] = { id, name: mascot?.name ?? '', color: mascot?.color ?? '#8b949e', branch: info?.branch ?? '', folder, status: engineStatus === 'waiting' ? 'waiting' : isBusy ? 'busy' : 'idle', waitingFor, at: now, added: info?.added ?? 0, removed: info?.removed ?? 0, pr: prInfo, memoryMb }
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
    await addTimeline($, kind === 'written' ? '✚' : '✎', `${kind === 'written' ? t().created : t().edited} ${path.split('/').pop()}`)
  }
  await update($, files, list => [...list.filter(one => !(one.path === path && one.kind === kind)), { path, kind }].slice(-MAX_FILES))
}

const shorten = (path: string, width: number): string => (path.length <= width ? path : `…${path.slice(path.length - width + 1)}`)

let dockPoll: { cancel: () => void } | undefined
let dockSeen = 0

async function createPullRequest($: EngineInterface, branch: string) {
  const made = await $.process.run(['gh', 'pr', 'create', '--fill', '--head', branch]).catch(() => null)
  if (made === null || made.exitCode !== 0) {
    $.ui.toast(t().prFailed)
    return
  }
  $.ui.toast(`${t().prCreated}: ${made.stdout.trim().split('\n').pop() ?? ''}`)
  await refreshRepo($, true)
}

async function pollDock($: EngineInterface) {
  const request = (await $.state.get({ plugin: 'session-mascot', key: 'dock' } as const)).value as { name: string; at: number } | null | undefined
  if (request === null || request === undefined || request.at <= dockSeen) {
    return
  }
  dockSeen = request.at
  if ((await togglePane($, request.name)) === 'noroom') {
    $.ui.toast(t().noRoom)
  }
}

type PaneOutcome = 'opened' | 'closed' | 'noroom'

async function togglePane($: EngineInterface, name: string): Promise<PaneOutcome> {
  if (name === 'files') {
    void refreshRepo($)
  } else if (name === 'sessions') {
    void publishSelf($)
  }
  const target = { files: [PANE, t().filesPaneTitle], sessions: [SESSIONS_PANE, t().sessionsPaneTitle], timeline: [TIMELINE_PANE, t().timelineTitle] }[name]
  if (target === undefined) {
    return 'closed'
  }
  const existing = (await $.ui.panes()).find(pane => pane.id === target[0])
  if (existing !== undefined && existing.isShown) {
    await $.ui.close({ id: target[0] })
    return 'closed'
  }
  for (const other of await $.ui.panes()) {
    if (other.id !== target[0] && (other.id === PANE || other.id === SESSIONS_PANE || other.id === TIMELINE_PANE)) {
      await $.ui.close({ id: other.id })
    }
  }
  const opened = await $.ui.open({ id: target[0], title: target[1], columns: 42, closeOnEscape: true })
  return opened.isPlaced ? 'opened' : 'noroom'
}

async function closeAllPanes($: EngineInterface) {
  for (const pane of await $.ui.panes()) {
    if (pane.id === PANE || pane.id === SESSIONS_PANE || pane.id === TIMELINE_PANE) {
      await $.ui.close({ id: pane.id })
    }
  }
}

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
    await $.command.register({ name: 'bc-close', description: 'Close every better-cli pane' })
    await $.command.register({ name: 'better-cli', description: 'List every better-cli command' })
    await $.command.register({ name: 'bc-lang', description: 'Interface language: en or es', argumentHint: '[en|es]' })
    const savedLang = await $.store.get('lang')
    const envLang = (await $.env.get('LANG')) ?? ''
    lang = savedLang === 'es' || savedLang === 'en' ? savedLang : envLang.startsWith('es') ? 'es' : 'en'
    if ((await $.store.get('welcomed')) !== true) {
      await $.store.set('welcomed', true)
      $.ui.toast(t().welcomeTip)
    }
    await $.command.register({ name: 'sessions', description: 'Show or hide the pane with every open session' })
    sessionStartedAt = await $.clock.now()
    await restoreTimeline($)
    if ((await read($, timeline)).length === 0) {
      await addTimeline($, '●', t().ev.started)
    }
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
    const staleRequest = (await $.state.get({ plugin: 'session-mascot', key: 'dock' } as const)).value as { at: number } | null | undefined
    dockSeen = Math.max(dockSeen, staleRequest?.at ?? 0)
    dockPoll?.cancel()
    dockPoll = $.clock.every(700, () => {
      pollDock($).catch(() => undefined)
    })
    return next(e)
  })

  on('session.end', async ($, e, next) => {
    refresher?.cancel()
    dockPoll?.cancel()
    beat?.cancel()
    turnTimer?.cancel()
    await unpublishSelf($)
    return next(e)
  })

  on('command.run', { command: 'files' }, async $ => {
    const outcome = await togglePane($, 'files')
    return { text: outcome === 'noroom' ? t().noRoom : outcome === 'opened' ? t().filesOpened : t().filesClosed }
  })

  on('command.run', { command: 'timeline' }, async $ => {
    const outcome = await togglePane($, 'timeline')
    return { text: outcome === 'noroom' ? t().noRoom : outcome === 'opened' ? t().timelineOpened : t().timelineClosed }
  })

  on('command.run', { command: 'chips' }, async ($, e) => {
    const arg = e.args.trim().toLowerCase()
    if (arg !== 'on' && arg !== 'off' && arg !== '') {
      return { text: t().chipsUsage }
    }
    const isOn = arg === '' ? !(await read($, chips)) : arg === 'on'
    await update($, chips, () => isOn)
    await $.store.set('chips', isOn)
    return { text: t().chipsState(isOn) }
  })

  on('session.state', async ($, e, next) => {
    await safe(async () => {
      engineStatus = e.status
      waitingFor = e.waitingFor ?? ''
      void publishSelf($)
      if (e.status === 'waiting') {
        const what = t().waitingKinds[waitingFor] ?? waitingFor
        await addTimeline($, '⏸', t().waitingLabel(what))
        if (await shouldNotify($, await loadNotify($))) {
          const folder = (await $.session.cwd()).split('/').pop() ?? ''
          void $.ui.notify(t().waitingNotify(what, folder), { title: 'Claude Code' })
        }
      }
    })
    return next(e)
  })

  on('command.run', { command: 'bc-close' }, async $ => {
    await closeAllPanes($)
    return { text: t().panesClosed }
  })

  on('command.run', { command: 'better-cli' }, async () => ({ text: t().helpText }))

  on('command.run', { command: 'bc-lang' }, async ($, e) => {
    const arg = e.args.trim().toLowerCase()
    if (arg !== 'en' && arg !== 'es') {
      return { text: t().langUsage }
    }
    lang = arg
    await $.store.set('lang', arg)
    return { text: t().langSet(arg) }
  })

  on('command.run', { command: 'sessions' }, async $ => {
    const outcome = await togglePane($, 'sessions')
    return { text: outcome === 'noroom' ? t().noRoom : outcome === 'opened' ? t().sessionsOpened : t().sessionsClosed }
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
      return { text: t().notifyUsage }
    }
    await $.store.set('notify', settings)
    return { text: t().notifyState(settings.isEnabled, settings.minSeconds, settings.isOnlyBlurred) }
  })

  on('turn.complete', async ($, e, next) => {
    await safe(async () => {
      void refreshRepo($)
      isBusy = false
      void publishSelf($)
      const isMainLoop = e.agentId === undefined
      if (isMainLoop) {
        await finishTurn($, Math.round(e.durationMs / 1000))
        if (e.isAborted) {
          await addTimeline($, '■', t().ev.interrupted)
        } else if (e.reason === 'error' || e.reason === 'refusal') {
          await addTimeline($, '✘', t().ev.failedTurn)
        }
      }
      const settings = await loadNotify($)
      const seconds = Math.round(e.durationMs / 1000)
      const isFailure = e.reason === 'error' || e.reason === 'refusal'
      if (isMainLoop && !e.isAborted && (isFailure || seconds >= settings.minSeconds) && (await shouldNotify($, settings))) {
        const folder = (await $.session.cwd()).split('/').pop() ?? ''
        const text = isFailure ? t().turnFailed(formatSeconds(seconds), folder) : t().turnDone(formatSeconds(seconds), folder)
        void $.ui.notify(text, { title: 'Claude Code' })
      }
    })
    return next(e)
  })

  on('session.send', async ($, e, next) => {
    await safe(async () => {
      if (e.agentId === undefined) {
        await addTimeline($, '✉', t().ev.peerSent)
      }
    })
    return next(e)
  })

  on('session.receive', async ($, e, next) => {
    await safe(async () => {
      const isPeer = e.origin.kind === 'peer' || e.origin.kind === 'peer-send-message'
      if (e.agentId === undefined && isPeer) {
        await addTimeline($, '✉', t().ev.peerGot)
      }
      if (e.agentId === undefined && isPeer && (await shouldNotify($, await loadNotify($)))) {
        const folder = (await $.session.cwd()).split('/').pop() ?? ''
        void $.ui.notify(t().peerWrote(folder), { title: 'Claude Code' })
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
        await addTimeline($, '›', t().promptSent)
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
        $.ui.toast(`⚠ ${t().risky(risk)}`)
        await addTimeline($, '⚠', t().risky(risk))
      }
    })
    const ran = await next(e)
    await safe(async () => {
      if (e.agentId === undefined) {
        if ((ran as { isError?: boolean } | undefined)?.isError === true) {
          await addTimeline($, '✘', t().ev.toolFailed(e.tool))
        } else if (e.tool === 'Task' || e.tool === 'Agent') {
          const description = (e as unknown as { description?: string }).description
          await addTimeline($, '◇', t().ev.subagent(typeof description === 'string' ? description : e.tool))
        } else if (e.tool === 'WebFetch') {
          const url = (e as unknown as { url?: string }).url
          await addTimeline($, '●', t().ev.web(typeof url === 'string' ? (url.split('/')[2] ?? url) : 'fetch'))
        }
      }
      if (typeof command === 'string') {
        const label = /\bgit\s+commit\b/.test(command) ? t().commit : /\bgit\s+push\b/.test(command) ? t().push : /\b(test|jest|vitest|pytest)\b/.test(command) ? t().tests : null
        if (label !== null) {
          await addTimeline($, '▶', t().ran(label))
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
    if (engineStatus === 'waiting') {
      parts.push(`${sgr('#ff9b54')}${t().waitingLabel(t().waitingKinds[waitingFor] ?? waitingFor)}\x1b[0m`)
    } else if (running !== null) {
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
      const status = pr === undefined ? { kind: 'open' as const, color: GRAY, icon: '' } : prStatus(pr)
      const branch = info.branch.length > 32 ? `…${info.branch.slice(-31)}` : info.branch
      const detail = pr === undefined ? '' : ` ${status.icon} #${pr.number} ${t()[status.kind]}`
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
    const { Box, Text, Button } = $.ui.resolve(e)
    const items = await read($, timeline)
    const width = Math.max(12, (e.props.bodyColumns ?? 30) - 10)
    return (
      <Box flexDirection="column">
        <Box flexDirection="row">
          <Text bold>{t().timelineTitle}</Text>
          <Text>{'  '}</Text>
          <Button key="close" label="  ✕  " onPress={() => $.ui.close({ id: TIMELINE_PANE })} />
        </Box>
        {items.length === 0 && <Text dimColor>{t().timelineEmpty}</Text>}
        {items.slice().reverse().map((item: TimelineItem, i: number) => (
          <Text key={i}>
            <Text dimColor>{`${item.at.padStart(5)} `}</Text>
            <Text color={ICON_COLORS[item.icon]}>{`${item.icon} `}</Text>
            {shorten(item.text, width)}
          </Text>
        ))}
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: SESSIONS_PANE }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    const rows = (await read($, sessions)).map(row => ({ ...row, memoryMb: row.memoryMb ?? 0, pr: row.pr ?? null, added: row.added ?? 0, removed: row.removed ?? 0, waitingFor: row.waitingFor ?? '', folder: row.folder ?? '' }))
    const width = Math.max(12, (e.props.bodyColumns ?? 30) - 8)

    if (rows.length === 0) {
      return (
        <Box flexDirection="column">
          <Box flexDirection="row">
            <Text bold>{t().sessionsTitle(0)}</Text>
            <Text>{'  '}</Text>
            <Button key="close" label="  ✕  " onPress={() => $.ui.close({ id: SESSIONS_PANE })} />
          </Box>
          <Text dimColor>{t().noSessions}</Text>
        </Box>
      )
    }

    return (
      <Box flexDirection="column">
        <Box flexDirection="row">
          <Text bold>{`${t().sessionsTitle(rows.length)}${rows.some(row => row.status === 'waiting') ? ` · ⏸ ${rows.filter(row => row.status === 'waiting').length}` : ''}${rows.some(row => row.memoryMb > 0) ? ` · ▥ ${rows.reduce((sum, row) => sum + row.memoryMb, 0)} MB` : ''}`}</Text>
          <Text>{'  '}</Text>
          <Button key="close" label="  ✕  " onPress={() => $.ui.close({ id: SESSIONS_PANE })} />
        </Box>
        {[...new Set(rows.map(row => row.folder))].map(folder => (
          <Box key={folder} flexDirection="column" marginTop={1}>
            <Text bold color="#8b949e">{`▌ ${shorten(folder, width)}`}</Text>
            {rows.filter(row => row.folder === folder).map(row => {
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
                        $.ui.toast(t().resumeCopied)
                      }}
                    />
                  </Box>
                  <Text color={row.status === 'waiting' ? '#ff9b54' : row.status === 'busy' ? YELLOW : GRAY} bold={row.status === 'waiting'}>{`    ${row.status === 'waiting' ? t().waitingLabel(t().waitingKinds[row.waitingFor] ?? row.waitingFor) : row.status === 'busy' ? t().thinking : t().idle}`}</Text>
                  <Box flexDirection="row">
                    <Text color={row.pr?.color ?? GRAY}>{`    ⎇ ${shorten(row.branch || '—', width - 8)}`}</Text>
                    {row.pr !== null && <Text color={row.pr.color}>{` ${row.pr.icon} #${row.pr.number}`}</Text>}
                  </Box>
                  {row.memoryMb > 0 && <Text color={row.memoryMb > 800 ? PR_COLORS.CLOSED : row.memoryMb > 400 ? YELLOW : GRAY}>{`    ▥ ${row.memoryMb} MB`}</Text>}
                  {(row.added > 0 || row.removed > 0) && (
                    <Text>
                      {'    '}
                      <Text color={PR_COLORS.OPEN}>{`+${row.added}`}</Text>
                      {' '}
                      <Text color={PR_COLORS.CLOSED}>{`−${row.removed}`}</Text>
                    </Text>
                  )}
                </Box>
              )
            })}
          </Box>
        ))}
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    const list = await read($, files)
    const info = await read($, repo)
    const current = await read($, tab)
    const isArmed = await read($, armed)
    const width = Math.max(12, (e.props.bodyColumns ?? 30) - 10)
    const lastPr = info?.prs.find(one => one.state === 'OPEN') ?? info?.prs[0]
    const branchColor = lastPr === undefined ? GRAY : prStatus(lastPr).color

    return (
      <Box flexDirection="column">
        <Box flexDirection="row" marginBottom={1}>
          {lastPr !== undefined ? (
            <Box flexDirection="row">
              <Text color={prStatus(lastPr).color} bold>{`${prStatus(lastPr).icon} #${lastPr.number} ${t().prStates[lastPr.isDraft && lastPr.state === 'OPEN' ? 'DRAFT' : lastPr.state] ?? lastPr.state}`}</Text>
              <Text>{'  '}</Text>
              <Button
                key="prurl"
                label="⧉"
                onPress={() => {
                  void $.ui.copy({ text: lastPr.url, surface: e.surface })
                  $.ui.toast(t().prCopied)
                }}
              />
            </Box>
          ) : info !== null && info.hasGh && !['main', 'master', 'develop', 'HEAD'].includes(info.branch) ? (
            <Button
              key="createpr"
              label={isArmed ? t().confirmPr : `⎇ ${t().createPr}`}
              variant={isArmed ? 'primary' : 'secondary'}
              onPress={async () => {
                if (isArmed) {
                  await update($, armed, () => false)
                  await createPullRequest($, info.branch)
                } else {
                  await update($, armed, () => true)
                  $.clock.after(5000, () => {
                    void update($, armed, () => false)
                  })
                }
              }}
            />
          ) : (
            <Text dimColor>{info === null ? '' : `⎇ ${info.branch}`}</Text>
          )}
          <Text>{'  '}</Text>
          <Button key="close" label="  ✕  " onPress={() => $.ui.close({ id: PANE })} />
        </Box>
        <Box flexDirection="row" marginBottom={1}>
          {([['files', t().tabFiles, 0], ['changes', t().tabChanges, info?.changes.length ?? 0], ['checks', t().tabChecks, info?.checks.length ?? 0]] as [PaneTab, string, number][]).map(([id, label, count]) => (
            <Box key={id} flexDirection="row">
              <Button key={id} label={count > 0 ? `${label} ${count}` : label} variant={current === id ? 'primary' : 'secondary'} onPress={() => update($, tab, () => id)} />
              <Text>{' '}</Text>
            </Box>
          ))}
        </Box>
        {current === 'files' && (
          <Box flexDirection="column">
        {info !== null && (
          <Box flexDirection="column" marginBottom={1}>
            <Text bold>{t().environment}</Text>
            <Text>{`▣ ${shorten(info.folder, width)}`}</Text>
            <Text color={branchColor}>{`⎇ ${shorten(info.branch, width)}`}</Text>
          </Box>
        )}
        {info !== null && (
          <Box flexDirection="column" marginBottom={1}>
            <Text bold>{t().changes}</Text>
            <Text>
              <Text color={PR_COLORS.OPEN}>{`+${info.added}`}</Text>
              {' '}
              <Text color={PR_COLORS.CLOSED}>{`−${info.removed}`}</Text>
            </Text>
            {info.prs.map(pr => (
              <Box key={`pr:${pr.number}`} flexDirection="row">
                <Text color={prStatus(pr).color}>{'⎇ '}</Text>
                <Button
                  label={`${shorten(pr.title, width)} #${pr.number}`}
                  onPress={() => {
                    void $.ui.copy({ text: pr.url, surface: e.surface })
                    $.ui.toast(t().prCopied)
                  }}
                />
              </Box>
            ))}
            {!info.hasGh && <Text dimColor>{t().noPrs}</Text>}
          </Box>
        )}
        <Button key="refresh" label={t().refresh} onPress={() => refreshRepo($, true)} />
        {list.length === 0 && <Text dimColor>{t().noFiles}</Text>}
        {SECTIONS.map(section => {
          const rows: FileEntry[] = list.filter(one => section.kinds.includes(one.kind)).reverse()
          if (rows.length === 0) {
            return null
          }
          return (
            <Box key={section.kinds.join()} flexDirection="column" marginBottom={1}>
              <Text bold color={section.color}>{`▌ ${section.title()} (${rows.length})`}</Text>
              {rows.map(one => {
                const { dir, base } = splitPath(one.path)
                const style = KIND_STYLE[one.kind]
                return (
                  <Box key={`${one.kind}:${one.path}`} flexDirection="column" marginTop={1}>
                    <Box flexDirection="row">
                      <Text color={style.color}>{`${style.icon} `}</Text>
                      <Text color={nameColor(base)} bold={one.kind !== 'read'}>{shorten(base, width - 4)}</Text>
                      <Text dimColor>{'  '}</Text>
                      <Button
                        key="copy"
                        label="⧉"
                        onPress={() => {
                          void $.ui.copy({ text: one.path, surface: e.surface })
                          $.ui.toast(t().pathCopied)
                        }}
                      />
                    </Box>
                    {dir !== '' && <Text color="#6e7681">{`  ${shorten(dir, width)}`}</Text>}
                  </Box>
                )
              })}
            </Box>
          )
        })}
          </Box>
        )}
        {current === 'changes' && (
          <Box flexDirection="column">
            {info === null || info.changes.length === 0 ? (
              <Text dimColor>{t().noChanges}</Text>
            ) : (
              <Box flexDirection="column">
                <Text>
                  <Text bold>{t().filesChanged(info.changes.length)}</Text>
                  <Text>{'  '}</Text>
                  <Text color={PR_COLORS.OPEN}>{`+${info.added}`}</Text>
                  {' '}
                  <Text color={PR_COLORS.CLOSED}>{`−${info.removed}`}</Text>
                </Text>
                {info.changes.map(change => {
                  const { dir, base } = splitPath(change.path)
                  const stats = change.isNew ? '' : `+${change.added}${change.removed > 0 ? ` −${change.removed}` : ''}`
                  const room = Math.max(8, width + 4 - stats.length - 4)
                  const shownBase = shorten(base, room)
                  const shownDir = shorten(dir, Math.max(0, room - shownBase.length))
                  const gap = Math.max(1, room - shownBase.length - shownDir.length + 1)
                  const isAdded = change.isNew || change.removed === 0
                  return (
                    <Button
                      key={change.path}
                      onPress={() => {
                        void $.ui.copy({ text: change.path, surface: e.surface })
                        $.ui.toast(t().pathCopied)
                      }}
                    >
                      <Text>
                        <Text color="#6e7681">{shownDir}</Text>
                        <Text color={nameColor(base)} bold>{shownBase}</Text>
                        <Text>{' '.repeat(gap)}</Text>
                        <Text color={PR_COLORS.OPEN}>{change.isNew ? t().newFile : `+${change.added}`}</Text>
                        {!change.isNew && change.removed > 0 && <Text color={PR_COLORS.CLOSED}>{` −${change.removed}`}</Text>}
                        <Text color={isAdded ? PR_COLORS.OPEN : '#d29922'}>{' ▣'}</Text>
                      </Text>
                    </Button>
                  )
                })}
              </Box>
            )}
          </Box>
        )}
        {current === 'checks' && (
          <Box flexDirection="column">
            {info === null || info.checks.length === 0 ? (
              <Text dimColor>{t().noChecks}</Text>
            ) : (
              <Box flexDirection="column">
                <Text bold color={info.checks.every(c => c.state === 'pass') ? PR_COLORS.OPEN : info.checks.some(c => c.state === 'fail') ? PR_COLORS.CLOSED : YELLOW}>
                  {t().checksSummary(info.checks.filter(c => c.state === 'pass').length, info.checks.length)}
                </Text>
                {info.checks.map(check => (
                  <Box key={check.name} flexDirection="row" marginTop={1}>
                    <Text color={check.state === 'pass' ? PR_COLORS.OPEN : check.state === 'fail' ? PR_COLORS.CLOSED : YELLOW}>
                      {check.state === 'pass' ? '✓ ' : check.state === 'fail' ? '✗ ' : '◐ '}
                    </Text>
                    <Button
                      label={shorten(check.name, width)}
                      onPress={() => {
                        void $.ui.copy({ text: check.url, surface: e.surface })
                        $.ui.toast(t().prCopied)
                      }}
                    />
                  </Box>
                ))}
              </Box>
            )}
          </Box>
        )}
      </Box>
    )
  })
}
