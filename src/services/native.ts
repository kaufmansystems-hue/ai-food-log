import { useEffect, useRef } from 'react'
import { flushSync } from 'react-dom'
import { Capacitor } from '@capacitor/core'

/** True inside the Android app, false in a browser. */
export const isApp = (): boolean => Capacitor.isNativePlatform()

/** Set up the phone's status bar. Only the app needs this. */
export async function startApp(): Promise<void> {
  if (!isApp()) return
  const { StatusBar, Style } = await import('@capacitor/status-bar')
  // Dark words on a light screen, light words on a dark one: it follows the phone's setting, like the screens do.
  const dark = matchMedia('(prefers-color-scheme: dark)')
  const match = () => void StatusBar.setStyle({ style: dark.matches ? Style.Dark : Style.Light }).catch(() => undefined)
  match()
  dark.addEventListener('change', match)
}

/** What the phone's Back button closes, newest first: an open sheet, then a full screen. */
const closers: (() => void)[] = []
/** What Escape closes on a computer, newest first. */
const escapes: (() => void)[] = []

function useCloser(list: (() => void)[], close: () => void): void {
  const latest = useRef(close)
  useEffect(() => {
    latest.current = close
  })
  useEffect(() => {
    const run = () => latest.current()
    list.push(run)
    matchBrowserBack()
    return () => {
      list.splice(list.indexOf(run), 1)
      matchBrowserBack()
    }
  }, [list])
}

/** While this screen is open, the phone's Back button and the Escape key close it. */
export function useBackButton(close: () => void): void {
  useCloser(closers, close)
  useCloser(escapes, close)
}

/** While this screen is open, the Escape key closes it. */
export const useEscapeKey = (close: () => void): void => useCloser(escapes, close)

export const anyWindowOpen = (): boolean => escapes.length > 0

/** Close the newest window. False when none is open. */
export function closeTopWindow(): boolean {
  const close = escapes.at(-1)
  close?.()
  return !!close
}

/** In a browser: how many screens Back has to go through, and the steps the browser is holding for them. */
let screensOpen: (() => number) | null = null
let steps = 0
let stepping = false
let soon = 0

/** Keeps one browser step for each open screen, so Back on the website closes screens too instead of leaving it. */
export function matchBrowserBack(): void {
  if (!screensOpen) return
  clearTimeout(soon)
  soon = window.setTimeout(() => {
    if (!screensOpen || stepping) return
    const want = closers.length + screensOpen()
    if (want < steps) {
      stepping = true
      history.go(want - steps)
      return
    }
    while (steps < want) history.pushState({ step: ++steps }, '')
  }, 0)
}

function listenInBrowser(otherwise: () => boolean, screens: () => number): () => void {
  screensOpen = screens
  steps = (history.state as { step?: number } | null)?.step ?? 0
  const onPop = (e: PopStateEvent) => {
    steps = (e.state as { step?: number } | null)?.step ?? 0
    // Our own tidying up after a screen was closed on the page.
    if (stepping) stepping = false
    // Forward does nothing: the extra step is taken back.
    else if (steps < closers.length + screens()) {
      const close = closers.at(-1)
      // Closed on the spot: counted late, the screen would look open and get its step back.
      flushSync(() => void (close ? close() : otherwise()))
    }
    matchBrowserBack()
  }
  window.addEventListener('popstate', onPop)
  matchBrowserBack()
  return () => {
    window.removeEventListener('popstate', onPop)
    screensOpen = null
  }
}

/**
 * Listen for Back. `otherwise` runs when nothing is open to close; it returns false when the app should go to the
 * background. `screens` says how many times `otherwise` can still go back.
 */
export async function listenForBackButton(otherwise: () => boolean, screens: () => number): Promise<() => void> {
  if (!isApp()) return listenInBrowser(otherwise, screens)
  const { App } = await import('@capacitor/app')
  const handle = await App.addListener('backButton', () => {
    const close = closers.at(-1)
    if (close) close()
    else if (!otherwise()) void App.minimizeApp()
  })
  return () => void handle.remove()
}
