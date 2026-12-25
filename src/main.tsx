import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import './index.css'
import App, { Opening } from './App.tsx'
import { isApp, startApp } from './services/native.ts'
import { startSession } from './services/session.ts'
import { startUpdates } from './services/updates.ts'

// The app carries its own files, so only the website needs this offline helper.
if (!isApp()) registerSW({ immediate: true })
void startApp()

async function start(): Promise<void> {
  // This comes first: the phone undoes new screens that don't report in within 30 seconds.
  void startUpdates().catch(() => undefined)
  const root = createRoot(document.getElementById('root')!)
  // The loading words show only if opening takes more than half a second.
  root.render(<Opening />)
  await startSession()
  root.render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
  // The opening screen fades away once the screens have drawn.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const boot = document.getElementById('boot')
      if (!boot) return
      boot.style.opacity = '0'
      setTimeout(() => boot.remove(), 300)
    }),
  )
}

void start()
