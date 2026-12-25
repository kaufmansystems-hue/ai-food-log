import { useEffect, useState } from 'react'
import Sheet from './Sheet.tsx'
import { Button } from './ui.tsx'
import { Toast, useToast } from './Toast.tsx'
import { onNewEntry, type Fast } from '../services/db.ts'
import { autoFasting, endFast, newFood } from '../services/fasting.ts'
import { hm } from '../services/fastingRules.ts'

/**
 * Starts and ends fasts by themselves while the app is open: the last food of the day starts one,
 * and other food during a fast asks "End your fast now?". Fasting drinks never do.
 */
export default function FastWatcher() {
  const [ask, setAsk] = useState<{ fast: Fast; at: number; name: string } | null>(null)
  const { toast, say, hide } = useToast()

  useEffect(() => {
    const check = () => void autoFasting().catch(() => undefined)
    check()
    const timer = window.setInterval(check, 60_000)
    const back = () => document.visibilityState === 'visible' && check()
    document.addEventListener('visibilitychange', back)
    const stop = onNewEntry((entry) => {
      // Once the food is saved.
      window.setTimeout(
        () =>
          void newFood(entry)
            .then((r) => {
              if (r?.kind === 'ask') setAsk((now) => now ?? { fast: r.fast, at: r.at, name: entry.name })
            })
            .catch(() => undefined),
        300,
      )
    })
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', back)
      stop()
    }
  }, [])

  return (
    <>
      {ask && (
        <Sheet title="End your fast now?" onClose={() => setAsk(null)}>
          <p className="text-sm text-muted">
            You logged {ask.name} {hm(ask.at - ask.fast.start)} into your fast.
          </p>
          <div className="mt-4 space-y-2">
            <Button
              onClick={() => {
                const { fast, at } = ask
                setAsk(null)
                void endFast(fast, at).then((back) => say(`Fast complete · ${hm(at - fast.start)}`, back))
              }}
            >
              Yes
            </Button>
            <Button variant="outline" size="md" className="w-full" onClick={() => setAsk(null)}>
              Not food, keep fasting
            </Button>
          </div>
        </Sheet>
      )}
      <Toast
        toast={toast}
        onUndo={(run) => {
          hide()
          void run()
        }}
      />
    </>
  )
}
