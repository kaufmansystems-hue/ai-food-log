import { useEffect, useState } from 'react'
import { Button, Card } from './ui.tsx'
import UpdateOffer from './UpdateOffer.tsx'
import { isApp } from '../services/native.ts'
import { appVersion, checkForUpdates, installedNumber, type FullUpdate } from '../services/updates.ts'

const MESSAGES = {
  current: "You're on the newest version.",
  quiet: 'A new version is ready. It starts the next time you open the app.',
  failed: "Couldn't check. Make sure you're online, then try again.",
}

/** The version, and a way to look for a new one. Updates never touch saved data. */
export default function UpdateCard() {
  const [checking, setChecking] = useState(false)
  const [message, setMessage] = useState('')
  const [update, setUpdate] = useState<FullUpdate | null>(null)
  const [appFile, setAppFile] = useState<number>()

  useEffect(() => {
    if (isApp()) void installedNumber().then(setAppFile)
  }, [])

  const check = async () => {
    setChecking(true)
    setMessage('')
    const result = await checkForUpdates()
    if (result.kind === 'full') setUpdate(result.update)
    else setMessage(MESSAGES[result.kind])
    setChecking(false)
  }

  return (
    <Card className="space-y-3 p-card">
      <h2 className="text-title font-extrabold tracking-tight">App version</h2>
      <p className="text-sm text-muted">
        Version {appVersion}
        {appFile ? ` · app file ${appFile}` : ''}. Updates never change your food log.
      </p>
      <Button variant="soft" size="md" disabled={checking} onClick={() => void check()} className="w-full">
        {checking ? 'Checking…' : 'Check for updates'}
      </Button>
      {message && <p className="text-sm text-ink">{message}</p>}
      {update && <UpdateOffer update={update} onClose={() => setUpdate(null)} />}
    </Card>
  )
}
