/*
 * Opening a coach screen from anywhere (Settings, Today, Progress, a food's amount box) without passing callbacks down.
 * The app listens and switches to the screen.
 */
import type { Food } from './db.ts'

export type CoachView = 'setup' | 'checkin' | 'history' | 'budget' | { solver: Food | null }

const listeners = new Set<(view: CoachView) => void>()

export function openCoach(view: CoachView): void {
  listeners.forEach((run) => run(view))
}

export function onOpenCoach(run: (view: CoachView) => void): () => void {
  listeners.add(run)
  return () => void listeners.delete(run)
}
