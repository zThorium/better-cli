export type Mascot = { name: string; color: string }
export type Phase = 'idle' | 'thinking' | 'pinged' | 'sending' | 'mail'

declare module 'claude-code' {
  interface PluginState {
    'session-mascot': { mascot: Mascot | null; phase: Phase; frame: number; from: string }
  }
}
