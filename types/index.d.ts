export type RecentFile = string

declare module 'claude-code' {
  interface PluginState {
    'mention-selection': { recent: Shaped<RecentFile[]> }
  }
}
