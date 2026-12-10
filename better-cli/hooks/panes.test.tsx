import { expect, test } from 'claude-code/testing'

const repoValue = {
  folder: 'app', branch: 'feature/x', added: 5, removed: 2, hasGh: true,
  prs: [], checks: [],
  changes: [{ path: 'src/a.ts', added: 5, removed: 2, isNew: false }, { path: 'docs/new.md', added: 0, removed: 0, isNew: true }],
}

for (const [requestId, tabName] of [['files', 'files'], ['files', 'changes'], ['files', 'checks'], ['sessions', 'files'], ['timeline', 'files']] as const) {
  test(`pane ${requestId}/${tabName} draws`, async ($, on) => {
    on('state.get', (_, e) => ({ value: { value: e.key === 'repo' ? repoValue : e.key === 'tab' ? tabName : e.key === 'sessions' ? { s1: { id: 's1', name: 'Ana', color: '#ff5fa2', branch: 'main', folder: 'app', status: 'idle', waitingFor: '', at: 1, added: 0, removed: 0, pr: null } } : e.key === 'files' ? [{ path: '/x/a.ts', kind: 'edited' }] : undefined, version: 1 } }))
    const ui = await $.ui.mount({
      plugin: 'better-cli', component: 'Pane', requestId, surface: 'terminal',
      props: { title: requestId, isFocused: false, bodyColumns: 40, placement: 'dock', scroll: { offset: 0, bodyRows: 20 }, view: {} },
    })
    expect(await ui.find({ type: 'Text' })).toBeTruthy()
    await ui.unmount()
  })
}
