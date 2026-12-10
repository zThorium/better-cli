import { expect, test } from 'claude-code/testing'

import { checkItems, checksOf, parseNumstat, prStatus, riskOf } from './logic'
import type { PullRequest } from '../types'

const pr = (over: Partial<PullRequest>): PullRequest => ({
  number: 1,
  title: 't',
  state: 'OPEN',
  isDraft: false,
  url: 'u',
  mergeable: 'MERGEABLE',
  checks: 'pass',
  ...over,
})

test('risky commands are flagged', async () => {
  expect(riskOf('rm -rf /tmp/x')).toBe('rm -rf')
  expect(riskOf('git push origin main --force')).toBe('push --force')
  expect(riskOf('git reset --hard HEAD~1')).toBe('reset --hard')
  expect(riskOf('psql -c "DROP TABLE users"')).toBe('DROP')
})

test('safe commands are not flagged', async () => {
  expect(riskOf('ls -la')).toBeNull()
  expect(riskOf('git push origin feature')).toBeNull()
  expect(riskOf('rm file.txt')).toBeNull()
})

test('PR status picks the right state', async () => {
  expect(prStatus(pr({ state: 'MERGED' })).kind).toBe('merged')
  expect(prStatus(pr({ state: 'CLOSED' })).kind).toBe('closed')
  expect(prStatus(pr({ isDraft: true })).kind).toBe('draft')
  expect(prStatus(pr({ mergeable: 'CONFLICTING' })).kind).toBe('conflicts')
  expect(prStatus(pr({ checks: 'fail' })).kind).toBe('ciFail')
  expect(prStatus(pr({ checks: 'pending' })).kind).toBe('ciRunning')
  expect(prStatus(pr({})).kind).toBe('ready')
})

test('a failing check wins over a pending one', async () => {
  expect(checksOf([{ conclusion: 'FAILURE' }, { status: 'IN_PROGRESS' }])).toBe('fail')
  expect(checksOf([{ status: 'IN_PROGRESS' }])).toBe('pending')
  expect(checksOf([{ conclusion: 'SUCCESS', status: 'COMPLETED' }])).toBe('pass')
  expect(checksOf(null)).toBe('none')
})

test('check items keep each check with its own state', async () => {
  const items = checkItems([
    { name: 'build', conclusion: 'SUCCESS', status: 'COMPLETED', detailsUrl: 'u1' },
    { name: 'lint', conclusion: 'FAILURE', status: 'COMPLETED' },
    { name: 'e2e', status: 'IN_PROGRESS' },
  ])
  expect(items.map(i => i.state)).toEqual(['pass', 'fail', 'pending'])
  expect(items[0].url).toBe('u1')
  expect(checkItems(null)).toEqual([])
})

test('numstat is parsed per file, binaries count as zero', async () => {
  const rows = parseNumstat('12\t3\tsrc/a.ts\n-\t-\tlogo.png\n')
  expect(rows).toEqual([
    { path: 'src/a.ts', added: 12, removed: 3, isNew: false },
    { path: 'logo.png', added: 0, removed: 0, isNew: false },
  ])
})
