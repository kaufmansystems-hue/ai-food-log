export function toDateStr(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${m}-${day}`
}

export const todayStr = (): string => toDateStr(new Date())

export function shiftDate(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number)
  return toDateStr(new Date(y, m - 1, d + days))
}

const toDate = (date: string): Date => {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(y, m - 1, d)
}

/** "Wednesday, Nov 4" */
export const formatLongDate = (date: string): string =>
  toDate(date).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })

/** Big page heading: "Your day." today, otherwise the day name. */
export function dayHeading(date: string): string {
  const today = todayStr()
  if (date === today) return 'Your day.'
  if (date === shiftDate(today, -1)) return 'Yesterday.'
  if (date === shiftDate(today, 1)) return 'Tomorrow.'
  return `${toDate(date).toLocaleDateString(undefined, { weekday: 'long' })}.`
}
