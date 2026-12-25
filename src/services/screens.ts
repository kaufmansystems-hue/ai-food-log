/*
 * Opening one of the app's screens from anywhere, without passing callbacks down. The app listens and shows it on top,
 * and Back returns to where it was opened from.
 */
export type Screen = 'today' | 'progress' | 'search' | 'log' | 'chat' | 'foods' | 'settings' | 'fasting' | 'coach'

const listeners = new Set<(screen: Screen) => void>()

export const openScreen = (screen: Screen): void => listeners.forEach((run) => run(screen))

export function onOpenScreen(run: (screen: Screen) => void): () => void {
  listeners.add(run)
  return () => void listeners.delete(run)
}
