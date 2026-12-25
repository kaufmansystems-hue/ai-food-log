import { useEffect, useRef, useState } from 'react'
import { MacroRing } from './MacroRing.tsx'
import { TIMING, pickTransition, reduceMotion, wordPicker, type Transition } from '../services/loadingWords.ts'

interface Props {
  /** What the app is doing, in plain words, for screen readers. */
  label: string
  /** "block" sits in its own soft box; "inline" fits in a row or a button. */
  variant?: 'block' | 'inline'
  className?: string
}

/**
 * The Macro Ring with changing words, shown while the app waits. It shows nothing for the first half second,
 * so quick waits never flash. It only draws; it never holds up the work it is waiting on.
 */
export default function LoadingWords({ label, variant = 'block', className = '' }: Props) {
  const [shown, setShown] = useState(false)
  const words = useRef<HTMLSpanElement>(null)
  // One transition for the whole wait.
  const [transition] = useState<Transition>(() => pickTransition())

  useEffect(() => {
    const timer = setTimeout(() => setShown(true), TIMING.showAfter)
    return () => clearTimeout(timer)
  }, [])

  useEffect(() => {
    if (!shown || !words.current) return
    const stop = { stopped: false }
    void run(words.current, transition, stop)
    return () => {
      stop.stopped = true
    }
  }, [shown, transition])

  const inline = variant === 'inline'
  return (
    <span
      role="status"
      data-loading-words={shown ? transition : 'waiting'}
      className={`lw ${inline ? 'lw-inline' : 'lw-block'} ${shown ? '' : 'lw-hidden'} ${className}`}
    >
      <span className="lw-label">{label}</span>
      <MacroRing className="lw-spin" />
      <span ref={words} className={`lw-word lw-${transition}`} aria-hidden="true" />
    </span>
  )
}

type Stop = { stopped: boolean }

const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms))

function wordSpan(text: string, dots: boolean): HTMLSpanElement {
  const s = document.createElement('span')
  s.className = dots ? 'lw-w lw-dots' : 'lw-w'
  s.textContent = text
  return s
}

async function run(el: HTMLElement, transition: Transition, stop: Stop): Promise<void> {
  const next = wordPicker()
  const still = reduceMotion()
  el.classList.toggle('lw-still', still)
  while (!stop.stopped) {
    if (still) {
      el.replaceChildren(wordSpan(next(), true))
      await sleep(TIMING.still)
    } else if (transition === 'type') await typeWord(el, next(), stop)
    else if (transition === 'cascade') await cascadeWord(el, next())
    else if (transition === 'scramble') await scrambleWord(el, next(), stop)
    else await swapWord(el, next())
  }
}

/** Fade and rise, Slot roll and Soft blur: the word comes in, stays, then leaves. */
async function swapWord(el: HTMLElement, word: string): Promise<void> {
  const w = wordSpan(word, true)
  el.replaceChildren(w)
  await sleep(TIMING.hold)
  w.classList.add('lw-out')
  await sleep(TIMING.leave)
}

async function cascadeWord(el: HTMLElement, word: string): Promise<void> {
  const w = wordSpan('', true)
  ;[...word].forEach((c, i) => {
    const ch = document.createElement('span')
    ch.className = 'lw-ch'
    ch.textContent = c === ' ' ? ' ' : c
    ch.style.animationDelay = `${i * TIMING.cascadeIn}ms`
    w.appendChild(ch)
  })
  el.replaceChildren(w)
  await sleep(TIMING.hold + word.length * TIMING.cascadeIn)
  ;[...w.children].forEach((ch, i) => ((ch as HTMLElement).style.animationDelay = `${i * TIMING.cascadeOut}ms`))
  w.classList.add('lw-out')
  await sleep(TIMING.cascadeLeave + word.length * TIMING.cascadeOut)
}

async function typeWord(el: HTMLElement, word: string, stop: Stop): Promise<void> {
  let w = el.querySelector<HTMLSpanElement>('.lw-w')
  if (!w || !el.querySelector('.lw-caret')) {
    w = wordSpan('', false)
    const caret = document.createElement('span')
    caret.className = 'lw-caret'
    el.replaceChildren(w, caret)
  }
  const text = `${word}…`
  for (let i = 1; i <= text.length && !stop.stopped; i++) {
    w.textContent = text.slice(0, i)
    await sleep(TIMING.typeIn)
  }
  await sleep(TIMING.typeHold)
  for (let i = text.length; i >= 0 && !stop.stopped; i--) {
    w.textContent = text.slice(0, i)
    await sleep(TIMING.typeOut)
  }
  await sleep(TIMING.typeGap)
}

const POOL = 'abcdefghijklmnopqrstuvwxyz'

async function scrambleWord(el: HTMLElement, word: string, stop: Stop): Promise<void> {
  const w = wordSpan('', false)
  el.replaceChildren(w)
  for (let s = 0; s <= TIMING.scrambleSteps && !stop.stopped; s++) {
    const fixed = Math.floor((s / TIMING.scrambleSteps) * word.length)
    const settled = document.createElement('span')
    settled.className = 'lw-settled'
    settled.textContent = word.slice(0, fixed)
    const pending = document.createElement('span')
    pending.className = 'lw-pending'
    pending.textContent = [...word.slice(fixed)].map((c) => (c === ' ' ? ' ' : POOL[Math.floor(Math.random() * POOL.length)])).join('')
    w.replaceChildren(settled, pending)
    await sleep(TIMING.scrambleStep)
  }
  w.textContent = `${word}…`
  await sleep(TIMING.scrambleHold)
}
