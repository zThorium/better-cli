export type FileKind = 'attached' | 'read' | 'written' | 'edited'
export type FileEntry = { path: string; kind: FileKind }
export type PullRequest = { number: number; title: string; state: 'OPEN' | 'MERGED' | 'CLOSED'; isDraft: boolean; url: string; mergeable: 'MERGEABLE' | 'CONFLICTING' | 'UNKNOWN'; checks: 'pass' | 'fail' | 'pending' | 'none' }
export type RepoInfo = { folder: string; branch: string; added: number; removed: number; prs: PullRequest[]; hasGh: boolean }

export type SessionRow = { id: string; name: string; color: string; branch: string; folder: string; status: 'busy' | 'idle'; at: number }

export type LiveTurn = { seconds: number; tools: number; cost: number }
export type TimelineItem = { at: string; icon: string; text: string }

declare module 'claude-code' {
  interface PluginState {
    'better-cli': { files: Shaped<FileEntry[]>; repo: Shaped<RepoInfo | null>; sessions: Shaped<SessionRow[]>; live: Shaped<LiveTurn | null>; last: Shaped<LiveTurn | null>; timeline: Shaped<TimelineItem[]>; chips: Shaped<boolean> }
    'session-mascot': { mascot: { name: string; color: string } | null }
  }
}
