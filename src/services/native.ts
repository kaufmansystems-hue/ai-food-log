import { useEffect, useRef } from 'react'
import { Capacitor } from '@capacitor/core'

/** True inside the Android app, false in a browser. */
export const isApp = (): boolean => Capacitor.isNativePlatform()

/** Set up the phone's status bar. Only the app needs this. */
export async function startApp(): Promise<void> {
  if (!isApp()) return
  const { StatusBar, Style } = await import('@capacitor/status-bar')
  await StatusBar.setStyle({ style: Style.Light }).catch(() => undefined)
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
    return () => {
      list.splice(list.indexOf(run), 1)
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

/** Listen for Back. `otherwise` runs when nothing is open to close; it returns false when the app should go to the background. */
export async function listenForBackButton(otherwise: () => boolean): Promise<() => void> {
  if (!isApp()) return () => undefined
  const { App } = await import('@capacitor/app')
  const handle = await App.addListener('backButton', () => {
    const close = closers.at(-1)
    if (close) close()
    else if (!otherwise()) void App.minimizeApp()
  })
  return () => void handle.remove()
}
