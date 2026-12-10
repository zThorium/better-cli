export type FileKind = 'attached' | 'read' | 'written' | 'edited'
export type FileEntry = { path: string; kind: FileKind }
export type PullRequest = { number: number; title: string; state: 'OPEN' | 'MERGED' | 'CLOSED'; isDraft: boolean; url: string; mergeable: 'MERGEABLE' | 'CONFLICTING' | 'UNKNOWN'; checks: 'pass' | 'fail' | 'pending' | 'none' }
export type CheckItem = { name: string; state: 'pass' | 'fail' | 'pending'; url: string }
export type ChangeItem = { path: string; added: number; removed: number; isNew: boolean }
export type RepoInfo = { folder: string; branch: string; added: number; removed: number; prs: PullRequest[]; hasGh: boolean; changes: ChangeItem[]; checks: CheckItem[] }
export type PaneTab = 'files' | 'changes' | 'checks'

export type SessionPr = { number: number; icon: string; color: string; kind: string }
export type SessionRow = { id: string; name: string; color: string; branch: string; folder: string; status: 'busy' | 'idle' | 'waiting'; waitingFor: string; at: number; added: number; removed: number; pr: SessionPr | null; memoryMb: number }

export type LiveTurn = { seconds: number; tools: number; cost: number }
export type TimelineItem = { at: string; icon: string; text: string }

declare module 'claude-code' {
  interface PluginState {
    'better-cli': { files: Shaped<FileEntry[]>; repo: Shaped<RepoInfo | null>; sessions: Shaped<SessionRow[]>; live: Shaped<LiveTurn | null>; last: Shaped<LiveTurn | null>; timeline: Shaped<TimelineItem[]>; chips: Shaped<boolean>; tab: Shaped<PaneTab>; armed: Shaped<boolean> }
    'session-mascot': { mascot: { name: string; color: string } | null; dock: { name: string; at: number } | null }
  }
}
