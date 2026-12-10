import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Mascot, Phase } from '../types'

const mascotAtom = atom({ plugin: 'session-mascot', key: 'mascot' } as const, null)
const phaseAtom = atom({ plugin: 'session-mascot', key: 'phase' } as const, 'idle')
const frameAtom = atom({ plugin: 'session-mascot', key: 'frame' } as const, 0)
const fromAtom = atom({ plugin: 'session-mascot', key: 'from' } as const, '')
const dockAtom = atom({ plugin: 'session-mascot', key: 'dock' } as const, null)

const PALETTE = ['#4f8cff', '#2ec4b6', '#b46bff', '#ff5fa2', '#f2c14e', '#6bd968', '#ff7a45', '#35c9e8']
const SPARKS = ['·', '∙', '✦', '˚', '✧', '·']

const toHex = (hue: number, sat: number, light: number): string => {
  const k = (n: number) => (n + hue / 30) % 12
  const a = sat * Math.min(light, 1 - light)
  const f = (n: number) => Math.round(255 * (light - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))))
  return '#' + [f(0), f(8), f(4)].map(v => v.toString(16).padStart(2, '0')).join('')
}

const COLOR_NAMES: Record<string, string> = {
  azul: '#4f8cff',
  turquesa: '#2ec4b6',
  violeta: '#b46bff',
  rosa: '#ff5fa2',
  amarillo: '#f2c14e',
  verde: '#6bd968',
  naranja: '#ff7a45',
  cian: '#35c9e8',
  rojo: '#e5484d',
  blue: '#4f8cff',
  teal: '#2ec4b6',
  purple: '#b46bff',
  pink: '#ff5fa2',
  yellow: '#f2c14e',
  green: '#6bd968',
  orange: '#ff7a45',
  cyan: '#35c9e8',
  red: '#e5484d',
}

const EXTRA = Array.from({ length: 16 }, (_, i) => toHex(i * 22.5 + 11, 0.7, 0.62))
const ALL_COLORS = [...PALETTE, ...EXTRA]
const STALE_MS = 30000
const HEARTBEAT_MS = 10000

type Claims = Record<string, { color: string; at: number }>

const colorOrder = (name: string): string[] => {
  let hash = 0
  for (const ch of name) {
    hash = (hash * 31 + ch.codePointAt(0)!) >>> 0
  }
  const start = hash % ALL_COLORS.length
  return [...ALL_COLORS.slice(start), ...ALL_COLORS.slice(0, start)]
}

async function claimColor($: EngineInterface, name: string, isKeepingCurrent: boolean, wanted?: string): Promise<string | null> {
  const id = await $.session.id()
  const order = colorOrder(name)
  for (let attempt = 0; attempt < 5; attempt++) {
    const now = await $.clock.now()
    const held = await $.store.get('claims', { isVersioned: true })
    const claims: Claims = { ...((held.value as Claims | undefined) ?? {}) }
    for (const key of Object.keys(claims)) {
      if (key !== id && now - claims[key].at > STALE_MS) {
        delete claims[key]
      }
    }
    const used = new Set(Object.entries(claims).filter(([key]) => key !== id).map(([, claim]) => claim.color))
    if (wanted !== undefined && used.has(wanted)) {
      return null
    }
    const own = claims[id]?.color
    const color = wanted ?? (isKeepingCurrent && own !== undefined && !used.has(own) ? own : (order.find(c => !used.has(c)) ?? order[0]))
    claims[id] = { color, at: now }
    const written = await $.store.set('claims', claims, { ifVersion: held.version })
    if (written.isSet) {
      return color
    }
  }
  return order[0]
}

async function releaseColor($: EngineInterface) {
  const id = await $.session.id()
  const held = await $.store.get('claims', { isVersioned: true })
  const claims: Claims = { ...((held.value as Claims | undefined) ?? {}) }
  delete claims[id]
  await $.store.set('claims', claims, { ifVersion: held.version })
}

let heartbeat: { cancel: () => void } | null = null
let currentName = ''

async function applyName($: EngineInterface, name: string, isKeepingCurrent: boolean, wanted?: string): Promise<boolean> {
  const color = await claimColor($, name, isKeepingCurrent, wanted)
  if (color === null) {
    return false
  }
  currentName = name
  const mascot: Mascot = { name, color }
  await update($, mascotAtom, () => mascot)
  if (!isKeepingCurrent) {
    await $.store.set(`mascot:${await $.session.id()}`, mascot)
  }
  heartbeat?.cancel()
  heartbeat = $.clock.every(HEARTBEAT_MS, () => {
    void applyName($, currentName, true)
  })
  return true
}

const escapeXml = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const cardSvg = (name: string, color: string): string => {
  const unit = 40
  const rect = (px: number, py: number, w: number, h: number, fill: string) =>
    `<rect x="${110 + px * unit}" y="${170 + py * unit}" width="${w * unit}" height="${h * unit}" rx="${unit * 0.18}" fill="${fill}"/>`
  const pet = [rect(0, 2, 1, 3, color), rect(9, 2, 1, 3, color), rect(1, 0, 8, 6, color), rect(2, 2, 1, 2, '#14161b'), rect(7, 2, 1, 2, '#14161b'), ...[1, 3, 6, 8].map(x => rect(x, 6, 1, 2, color))].join('')
  const label = escapeXml(name.length > 18 ? `${name.slice(0, 17)}…` : name)
  const font = 'font-family="Menlo,Monaco,monospace"'
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 630" width="1200" height="630"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0d1117"/><stop offset="1" stop-color="#1b1f2a"/></linearGradient></defs><rect width="1200" height="630" fill="url(#g)"/><rect width="14" height="630" fill="${color}"/>${pet}<text x="600" y="300" ${font} font-size="84" font-weight="700" fill="#f0f6fc">${label}</text><text x="600" y="360" ${font} font-size="30" fill="#8b949e">my Claude Code session</text><rect x="600" y="400" width="160" height="8" rx="4" fill="${color}"/><text x="110" y="585" ${font} font-size="26" fill="#6e7681">better-cli · github.com/zThorium/better-cli</text></svg>`
}

const slugOf = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'session'

let timer: { cancel: () => void } | null = null
let endTimer: { cancel: () => void } | null = null
let current: Phase = 'idle'
let base: Phase = 'idle'
const SCENE_MS = 1800

async function setPhase($: EngineInterface, phase: Phase) {
  endTimer?.cancel()
  endTimer = null
  current = phase
  if (phase === 'idle' || phase === 'thinking') {
    base = phase
  }
  await update($, frameAtom, () => 0)
  await update($, phaseAtom, () => phase)
  timer?.cancel()
  timer = null
  if (phase !== 'idle') {
    timer = $.clock.every(300, () => {
      void update($, frameAtom, n => ((n ?? 0) + 1) % 1000)
    })
  }
}

async function playScene($: EngineInterface, scene: Phase, then: Phase | 'base') {
  await setPhase($, scene)
  endTimer = $.clock.after(SCENE_MS, () => {
    void setPhase($, then === 'base' ? base : then)
  })
}

export const register: Register = on => {
  on('command.run', { command: 'rename' }, async ($, e, next) => {
    const name = e.args.trim()
    if (name !== '') {
      await applyName($, name, false)
    }
    return next(e)
  })

  on('command.run', { command: 'mascot-card' }, async $ => {
    const mascot = (await $.state.get({ plugin: 'session-mascot', key: 'mascot' } as const)).value
    if (mascot === null || mascot === undefined || currentName === '') {
      return { text: 'Name this session first with /rename <name>.' }
    }
    const home = (await $.env.get('HOME')) ?? ''
    const base = `${home}/Downloads/mascot-card-${slugOf(mascot.name)}`
    const label = mascot.name === (await $.session.id()) ? 'Claude Code' : mascot.name
    try {
      await $.fs.write(`${base}.svg`, cardSvg(label, mascot.color))
    } catch {
      return { text: 'Could not write the card to ~/Downloads.' }
    }
    const converted = await $.process.run(['sips', '-s', 'format', 'png', `${base}.svg`, '--out', `${base}.png`]).catch(() => null)
    const isPng = converted !== null && converted.exitCode === 0
    return { text: isPng ? `Card saved: ${base}.png (and .svg)` : `Card saved: ${base}.svg (open it in a browser to screenshot it)` }
  })

  on('command.run', { command: 'mascot-color' }, async ($, e) => {
    const arg = e.args.trim().toLowerCase()
    const wanted = COLOR_NAMES[arg] ?? (/^#[0-9a-f]{6}$/.test(arg) ? arg : undefined)
    if (wanted === undefined) {
      return { text: 'Usage: /mascot-color <blue|teal|purple|pink|yellow|green|orange|cyan|red|#rrggbb> (azul, rojo, verde... also work)' }
    }
    if (currentName === '') {
      return { text: 'Name this session first with /rename <name>.' }
    }
    const isSet = await applyName($, currentName, false, wanted)
    return { text: isSet ? `Color ${arg} set.` : `${arg} is already used by another open session. Pick another.` }
  })

  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'mascot-card', description: 'Save a shareable image card of your mascot to ~/Downloads' })
    await $.command.register({
      name: 'mascot-color',
      description: 'Change the mascot color (blue, red, green, ... or #rrggbb)',
      argumentHint: '[color]',
    })
    const saved = (await $.store.get(`mascot:${await $.session.id()}`)) as Mascot | undefined
    const live = (await $.state.get({ plugin: 'session-mascot', key: 'mascot' } as const)).value ?? undefined
    if (saved === undefined && live !== undefined) {
      await applyName($, live.name, false, live.color)
    }
    if (saved === undefined && live === undefined) {
      await applyName($, await $.session.id(), false)
    }
    if (saved !== undefined) {
      const isRestored = await applyName($, saved.name, false, saved.color)
      if (!isRestored) {
        await applyName($, saved.name, false)
      }
    }
    return next(e)
  })

  on('session.end', async ($, e, next) => {
    heartbeat?.cancel()
    await releaseColor($)
    return next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    if (e.command === undefined) {
      await setPhase($, 'thinking')
    }
    return next(e)
  })

  on('session.state', async ($, e, next) => {
    if (e.status === 'waiting') {
      await setPhase($, 'waiting')
    } else if (current === 'waiting') {
      await setPhase($, e.status === 'busy' ? 'thinking' : 'idle')
    }
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    if (current === 'pinged' || current === 'mail') {
      base = 'idle'
    } else {
      await setPhase($, 'idle')
    }
    return next(e)
  })

  on('session.receive', async ($, e, next) => {
    if (e.agentId === undefined && (e.origin.kind === 'peer' || e.origin.kind === 'peer-send-message')) {
      await update($, fromAtom, () => e.text.replace(/\s+/g, ' ').slice(0, 24))
      await playScene($, 'mail', 'pinged')
      $.ui.toast('Another session wrote to this one')
    }
    return next(e)
  })

  on('session.send', async ($, e, next) => {
    if (e.agentId === undefined) {
      await playScene($, 'sending', 'base')
    }
    return next(e)
  })

  on('ui.message', async ($, e, next) => {
    const data = e.data as { open?: string } | null
    if (data !== null && typeof data === 'object' && typeof data.open === 'string') {
      const at = await $.clock.now()
      await update($, dockAtom, () => ({ name: data.open as string, at }))
    }
    return next(e)
  })

  on('ui.render', { component: 'BesidePrompt' }, async ($, e, next) => {
    const mascot = await read($, mascotAtom)
    if (mascot === null || e.props.maxColumns < 14) {
      return next(e)
    }
    const phase = await read($, phaseAtom)
    const frame = await read($, frameAtom)
    const from = await read($, fromAtom)
    const { Box, Text, Client } = $.ui.resolve(e)
    const c = mascot.color
    const spark = (offset: number) => (phase === 'thinking' ? SPARKS[(frame + offset) % SPARKS.length] : ' ')
    const isBlink = phase === 'thinking' && frame % 4 === 3
    const isWave = (phase === 'pinged' && frame % 2 === 0) || (phase === 'sending' && frame < 2) || (phase === 'mail' && frame >= 4) || phase === 'waiting'
    const head = isBlink ? '▐▀███▀▌' : isWave ? '▟▛███▜▙' : '▐▛███▜▌'
    const body = '▝▜█████▛▘'
    const legs = phase === 'idle' || frame % 2 === 0 ? '▘▘ ▝▝' : '▝▝ ▘▘'
    const alert = phase === 'pinged' && frame % 2 === 0 ? '!' : phase === 'waiting' && frame % 2 === 0 ? '?' : ' '
    const envelopeRow = Math.min(Math.floor(frame / 2), 2)
    const extra = (row: number): string => {
      if (phase === 'sending' && row === 0 && frame >= 1 && frame <= 4) {
        return `${' '.repeat(frame - 1)}✉`
      }
      if (phase === 'mail' && row === envelopeRow) {
        return ' ✉'
      }
      return ''
    }
    const rows = [`${spark(0)}${head}${spark(3)}${alert}`, `${body}${spark(1)}`, `  ${legs}  ${spark(4)}`]

    return (
      <Box flexDirection="column">
        {rows.map((row, i) => (
          <Text key={i} color={c}>
            {row.padEnd(10)}
            <Text color="#ffd866" bold>{extra(i).padEnd(4)}</Text>
          </Text>
        ))}
        <Box marginLeft={2}>
          <Client key="dock" module="./dock.tsx" props={{ color: c }} />
        </Box>
        {phase === 'pinged' && from !== '' ? <Text color={c} dimColor>{`← ${from}`}</Text> : null}
      </Box>
    )
  })
}
