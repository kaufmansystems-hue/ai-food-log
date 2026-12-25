import LoadingWords from './LoadingWords.tsx'
import { useEffect, useRef, useState } from 'react'
import { Button } from './ui.tsx'
import { MicIcon } from './icons.tsx'
import { listen, speechSupported, type SpeechProblem } from '../services/speech.ts'

export type VoiceState = { kind: 'idle' } | { kind: 'listening' } | { kind: 'working' } | { kind: 'error'; message: string }

const NOT_SUPPORTED = "Voice input doesn't work in this browser or on this phone. Please type what you ate instead."
const TOO_SLOW = 'That took too long. Try again or type it.'
/** Turning a recording into words goes through the internet, so give it a fair while. */
const WORKING_LIMIT_MS = 25000

const MESSAGES: Record<SpeechProblem, string> = {
  blocked: 'The microphone is blocked. Allow it in your browser or phone settings, then try again.',
  'no-mic': 'No microphone was found. Please type what you ate instead.',
  offline: 'Voice input needs an internet connection. Please type what you ate instead.',
  'nothing-heard': "Didn't catch that. Try again or type it.",
  failed: "Voice input didn't work. Try again or type it.",
}

export function useVoice(onText: (text: string) => void) {
  const [state, setState] = useState<VoiceState>({ kind: 'idle' })
  const stop = useRef<(() => void) | null>(null)
  const timer = useRef<number | undefined>(undefined)

  useEffect(
    () => () => {
      window.clearTimeout(timer.current)
      stop.current?.()
    },
    [],
  )

  const start = () => {
    if (!speechSupported()) {
      setState({ kind: 'error', message: NOT_SUPPORTED })
      return
    }
    let heard = false
    let ended = false
    const finish = (message?: string) => {
      if (ended) return
      ended = true
      window.clearTimeout(timer.current)
      stop.current = null
      setState(message ? { kind: 'error', message } : { kind: 'idle' })
    }
    setState({ kind: 'listening' })
    stop.current = listen({
      onText: (said) => {
        heard = true
        onText(said)
      },
      onWorking: () => {
        if (ended) return
        setState({ kind: 'working' })
        window.clearTimeout(timer.current)
        timer.current = window.setTimeout(() => finish(TOO_SLOW), WORKING_LIMIT_MS)
      },
      onEnd: (problem) => {
        if (heard) finish()
        else finish(MESSAGES[problem ?? 'nothing-heard'])
      },
    })
  }

  const toggle = () => {
    if (state.kind === 'listening') stop.current?.()
    else if (state.kind !== 'working') start()
  }

  return { state, toggle }
}

const LABEL: Record<VoiceState['kind'], string> = { idle: 'Speak', error: 'Speak', listening: 'Listening', working: 'Working' }

export function SpeakButton({ state, onClick }: { state: VoiceState; onClick: () => void }) {
  return (
    <Button variant="soft" size="md" onClick={onClick} disabled={state.kind === 'working'} aria-pressed={state.kind === 'listening'} className="px-1!">
      <MicIcon className="size-4 shrink-0" />
      {LABEL[state.kind]}
    </Button>
  )
}

export function VoiceStatus({ state }: { state: VoiceState }) {
  if (state.kind === 'idle') return null
  if (state.kind === 'error') return <p role="alert" className="mt-2 rounded-control bg-danger-soft px-3 py-2 text-sm text-danger">{state.message}</p>
  return (
    <p role="status" className="mt-2 rounded-control bg-soft px-3 py-2 text-sm text-brand">
      {state.kind === 'listening' ? 'Listening… say what you ate, then tap Listening to stop.' : <LoadingWords label="Working on what you said" variant="inline" />}
    </p>
  )
}
