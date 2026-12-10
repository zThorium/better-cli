import type { CheckItem, ChangeItem, PullRequest } from '../types'

export const PR_COLORS = { OPEN: '#3fb950', MERGED: '#a371f7', CLOSED: '#f85149', DRAFT: '#8b949e' }
export const GRAY = '#8b949e'
export const YELLOW = '#d29922'

export type RawCheck = { name?: string; context?: string; workflowName?: string; conclusion?: string; status?: string; state?: string; detailsUrl?: string; targetUrl?: string }
export type RawChecks = RawCheck[] | null

const FAILED = ['FAILURE', 'TIMED_OUT', 'CANCELLED', 'ACTION_REQUIRED', 'ERROR']

export const checksOf = (rollup: RawChecks): PullRequest['checks'] => {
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

const stateOfCheck = (c: RawCheck): CheckItem['state'] =>
  FAILED.includes(c.conclusion ?? '') || FAILED.includes(c.state ?? '') ? 'fail' : (c.status !== undefined && c.status !== 'COMPLETED') || c.state === 'PENDING' ? 'pending' : 'pass'

export const checkItems = (rollup: RawChecks): CheckItem[] =>
  (rollup ?? []).map(c => ({ name: c.name ?? c.context ?? c.workflowName ?? 'check', state: stateOfCheck(c), url: c.detailsUrl ?? c.targetUrl ?? '' }))

export const parseNumstat = (output: string): ChangeItem[] =>
  output
    .split('\n')
    .filter(line => line.trim() !== '')
    .map(line => {
      const [added, removed, ...rest] = line.split('\t')
      return { path: rest.join('\t'), added: Number(added) || 0, removed: Number(removed) || 0, isNew: false }
    })

export type PrKind = 'merged' | 'closed' | 'draft' | 'conflicts' | 'ciFail' | 'ciRunning' | 'ready' | 'open'

export const prStatus = (pr: PullRequest): { kind: PrKind; color: string; icon: string } => {
  if (pr.state === 'MERGED') return { kind: 'merged', color: PR_COLORS.MERGED, icon: '✔' }
  if (pr.state === 'CLOSED') return { kind: 'closed', color: PR_COLORS.CLOSED, icon: '✘' }
  if (pr.isDraft) return { kind: 'draft', color: PR_COLORS.DRAFT, icon: '◌' }
  if (pr.mergeable === 'CONFLICTING') return { kind: 'conflicts', color: PR_COLORS.CLOSED, icon: '⚠' }
  if (pr.checks === 'fail') return { kind: 'ciFail', color: PR_COLORS.CLOSED, icon: '✗' }
  if (pr.checks === 'pending') return { kind: 'ciRunning', color: YELLOW, icon: '…' }
  return { kind: pr.checks === 'pass' ? 'ready' : 'open', color: PR_COLORS.OPEN, icon: '●' }
}

const RISKS: { re: RegExp; label: string }[] = [
  { re: /\brm\s+(-[a-z]*r[a-z]*f|-[a-z]*f[a-z]*r|--recursive)/i, label: 'rm -rf' },
  { re: /\bgit\s+push\b.*(--force|\s-f\b)/i, label: 'push --force' },
  { re: /\bgit\s+reset\s+--hard/i, label: 'reset --hard' },
  { re: /\bgit\s+clean\s+-[a-z]*f/i, label: 'git clean -f' },
  { re: /\bdrop\s+(table|database|schema)\b/i, label: 'DROP' },
  { re: /\btruncate\s+table\b/i, label: 'TRUNCATE' },
  { re: /\bmkfs\b|\bdd\s+if=/i, label: 'disk' },
  { re: /\bchmod\s+-R\s+777/i, label: 'chmod 777' },
]

export const riskOf = (command: string): string | null => RISKS.find(r => r.re.test(command))?.label ?? null

export const sgr = (hex: string): string => {
  const n = parseInt(hex.slice(1), 16)
  return `\x1b[38;2;${(n >> 16) & 255};${(n >> 8) & 255};${n & 255}m`
}
