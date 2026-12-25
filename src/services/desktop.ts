import { useSyncExternalStore } from 'react'
import { isApp } from './native.ts'

/** A computer-sized window. Anything narrower, and the Android app at any size, keeps the phone layout. */
const wide = window.matchMedia('(min-width: 1024px)')

export const isDesktop = (): boolean => !isApp() && wide.matches

/** The `desk:` styles in the screens switch on from this one mark on the page. */
const mark = (): void => void document.documentElement.classList.toggle('desk', isDesktop())
mark()
wide.addEventListener('change', mark)

const watch = (changed: () => void): (() => void) => {
  wide.addEventListener('change', changed)
  return () => wide.removeEventListener('change', changed)
}

export const useDesktop = (): boolean => useSyncExternalStore(watch, isDesktop)

/** A wide computer window, with room for My Foods to show the open food beside the list. */
const roomy = window.matchMedia('(min-width: 1440px)')
const watchRoomy = (changed: () => void): (() => void) => {
  roomy.addEventListener('change', changed)
  return () => roomy.removeEventListener('change', changed)
}
export const useRoomy = (): boolean => useSyncExternalStore(watchRoomy, () => isDesktop() && roomy.matches)
