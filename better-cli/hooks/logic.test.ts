import { expect, test } from 'claude-code/testing'

import { checksOf, prStatus, riskOf } from './logic'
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
