/*
 * Remembers answers from the AI and the food database, so asking again is instant and free.
 * It is only a shortcut: it lives apart from my saved data, and losing it costs nothing.
 */
const DAY_MS = 86_400_000

interface Saved<T> {
  at: number
  value: T
}

export function createCache<T>(name: string, days: number, limit: number) {
  const storageKey = `cache:${name}`
  const load = (): Record<string, Saved<T>> => {
    try {
      return JSON.parse(localStorage.getItem(storageKey) ?? '{}') as Record<string, Saved<T>>
    } catch {
      return {}
    }
  }
  const tidy = (key: string): string => key.trim().toLowerCase().replace(/\s+/g, ' ')

  return {
    get(key: string): T | undefined {
      const hit = load()[tidy(key)]
      return hit && Date.now() - hit.at < days * DAY_MS ? hit.value : undefined
    },
    set(key: string, value: T): void {
      const all = load()
      all[tidy(key)] = { at: Date.now(), value }
      const newest = Object.entries(all)
        .sort((a, b) => b[1].at - a[1].at)
        .slice(0, limit)
      try {
        localStorage.setItem(storageKey, JSON.stringify(Object.fromEntries(newest)))
      } catch {
        // Storage is full or blocked, so this answer just isn't remembered.
      }
    },
  }
}
