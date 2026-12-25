import { useEffect, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { MacroRing } from './MacroRing.tsx'
import { Button, DeskScrim, deskWindow, inputClass } from './ui.tsx'
import { useBackButton } from '../services/native.ts'
import { endSeeThrough, mlkitInApp, startMlKit } from '../services/mlkit.ts'
import { ease, resting, toBox, withHeight, type Pt, type Rect } from '../services/scanFrame.ts'
import { sensibleFrame } from '../services/mlkitFrame.ts'

interface Props {
  onDetected: (code: string) => void
  onClose: () => void
}

interface NativeDetector {
  detect(source: HTMLVideoElement): Promise<{ rawValue: string; cornerPoints?: Pt[]; boundingBox?: DOMRectReadOnly }[]>
}
type NativeDetectorCtor = new (opts: { formats: string[] }) => NativeDetector

const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128']
const CONSTRAINTS: MediaStreamConstraints = { video: { facingMode: 'environment' }, audio: false }

/** Android draws a gray play button on a video with no poster, so give it an invisible one. */
const NO_POSTER = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'

/**
 * Where a barcode was seen: in the camera picture's pixels (web readers), or on the screen in CSS pixels (ML Kit,
 * which gives a few possible readings of its corners; the first that lands sensibly in the box is used).
 */
type Seen = { code: string; space: 'picture'; points: Pt[] } | { code: string; space: 'screen'; candidates: Pt[][] }

/**
 * Starts reading; resolves to a stop function and which reader is used. ML Kit in app files that have it,
 * otherwise BarcodeDetector when present, else @zxing/browser. Each reader reports where the barcode is.
 */
async function startReader(video: HTMLVideoElement, onSeen: (s: Seen) => void): Promise<{ stop: () => void; reader: 'mlkit' | 'web' }> {
  if (mlkitInApp()) {
    try {
      return { stop: await startMlKit((code, candidates) => onSeen({ code, candidates, space: 'screen' })), reader: 'mlkit' }
    } catch {
      // ML Kit can't start on this phone, so the web scanner takes over by itself.
    }
  }
  const Native = (window as unknown as { BarcodeDetector?: NativeDetectorCtor }).BarcodeDetector
  if (Native) {
    const stream = await navigator.mediaDevices.getUserMedia(CONSTRAINTS)
    video.srcObject = stream
    await video.play()
    const detector = new Native({ formats: FORMATS })
    const timer = setInterval(() => {
      void detector
        .detect(video)
        .then((codes) => {
          const c = codes[0]
          if (!c) return
          const b = c.boundingBox
          const points = c.cornerPoints?.length ? c.cornerPoints : b ? [{ x: b.x, y: b.y }, { x: b.x + b.width, y: b.y + b.height }] : []
          onSeen({ code: c.rawValue, points, space: 'picture' })
        })
        .catch(() => undefined)
    }, 120)
    return {
      stop: () => {
        clearInterval(timer)
        stream.getTracks().forEach((t) => t.stop())
      },
      reader: 'web',
    }
  }
  const { BrowserMultiFormatReader } = await import('@zxing/browser')
  const controls = await new BrowserMultiFormatReader().decodeFromConstraints(CONSTRAINTS, video, (result) => {
    if (result) onSeen({ code: result.getText(), points: (result.getResultPoints() ?? []).map((p) => ({ x: p.getX(), y: p.getY() })), space: 'picture' })
  })
  return { stop: () => controls.stop(), reader: 'web' }
}

/** A short, quiet tick when a barcode is read. */
function tick(): void {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctx) return
    const ctx = new Ctx()
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.frequency.value = 1400
    gain.gain.setValueAtTime(0.06, ctx.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.06)
    osc.connect(gain).connect(ctx.destination)
    osc.start()
    osc.stop(ctx.currentTime + 0.07)
    osc.onended = () => void ctx.close()
  } catch {
    // A tick is only a nicety.
  }
}

/** How long the frame glides onto the barcode, then holds tight and blue, before the product is looked up. */
export const SCAN_TIMING = { glide: 260, hold: 500 }

/** The frame's colour once it has a barcode. */
const FOUND_BLUE = '#2F6FED'

/**
 * While ML Kit scans, its camera picture is behind the whole app. This covers every part of the screen in the app's
 * background colour, edges and status bar included, leaving only the rounded scan box see-through. It sits outside
 * the scanner's own layout, so nothing can clip it.
 */
function SeeThroughBox({ boxRef }: { boxRef: RefObject<HTMLDivElement | null> }) {
  const [place, setPlace] = useState<{ left: number; top: number; width: number; height: number; radius: string } | null>(null)
  useEffect(() => {
    let frame = 0
    const step = () => {
      const box = boxRef.current
      if (box) {
        const r = box.getBoundingClientRect()
        const radius = getComputedStyle(box).borderRadius
        setPlace((now) => (now && now.left === r.left && now.top === r.top && now.width === r.width && now.height === r.height && now.radius === radius ? now : { left: r.left, top: r.top, width: r.width, height: r.height, radius }))
      }
      frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [boxRef])
  return createPortal(
    <div
      aria-hidden="true"
      data-cover="mlkit"
      className="scanner-root pointer-events-none fixed z-40"
      style={
        place
          ? { left: place.left, top: place.top, width: place.width, height: place.height, borderRadius: place.radius, boxShadow: '0 0 0 300vmax #F7F6F2' }
          : { inset: 0, background: '#F7F6F2' }
      }
    />,
    document.body,
  )
}

type Phase = 'resting' | 'found' | 'read'

export default function BarcodeScanner({ onDetected, onClose }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  const detectedRef = useRef(onDetected)
  detectedRef.current = onDetected
  const [failed, setFailed] = useState(false)
  /** The camera is really showing a picture. */
  const [playing, setPlaying] = useState(false)
  const [manual, setManual] = useState('')
  const [reader, setReader] = useState<'mlkit' | 'web' | null>(null)
  const [phase, setPhase] = useState<Phase>('resting')
  const [shown, setShown] = useState<Rect | null>(null)
  const target = useRef<Rect | null>(null)
  const phaseRef = useRef<Phase>('resting')
  const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

  // The brackets glide towards where the barcode is, a little each frame, so they follow smoothly without jitter.
  useEffect(() => {
    let frame = 0
    const step = () => {
      const box = boxRef.current
      if (box) {
        const size = { w: box.clientWidth, h: box.clientHeight }
        const goal = phaseRef.current === 'resting' || !target.current ? resting(size) : target.current
        setShown((now) => {
          if (!now || still) return goal
          const next = ease(now, goal)
          // Close enough: stop redrawing until something moves.
          return Math.abs(next.x - now.x) + Math.abs(next.y - now.y) + Math.abs(next.w - now.w) + Math.abs(next.h - now.h) < 0.5 ? now : next
        })
      }
      frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [still])

  useEffect(() => {
    let done = false
    let stop: (() => void) | undefined
    const onSeen = (seen: Seen) => {
      const { code, space } = seen
      if (done || phaseRef.current === 'read') return
      const box = boxRef.current
      const video = videoRef.current
      if (box) {
        const size = { w: box.clientWidth, h: box.clientHeight }
        const r = box.getBoundingClientRect()
        const readings =
          space === 'screen'
            ? seen.candidates.map((points) => points.map((p) => ({ x: p.x - r.left, y: p.y - r.top })))
            : [toBox(seen.points, { w: video?.videoWidth ?? 0, h: video?.videoHeight ?? 0 }, size)]
        // Points that look wrong never make the frame jump: it simply turns blue where it is.
        for (const inBox of readings) {
          const rect = sensibleFrame(inBox, size)
          if (rect) {
            target.current = withHeight(rect)
            break
          }
        }
      }
      if (phaseRef.current === 'found') return
      phaseRef.current = 'found'
      setPhase('found')
      setTimeout(() => {
        if (done) return
        phaseRef.current = 'read'
        setPhase('read')
        navigator.vibrate?.(60)
        tick()
        setTimeout(() => {
          if (done) return
          done = true
          detectedRef.current(code)
        }, SCAN_TIMING.hold)
      }, SCAN_TIMING.glide)
    }
    startReader(videoRef.current!, onSeen)
      .then((s) => {
        if (done) return s.stop()
        stop = s.stop
        setReader(s.reader)
        if (s.reader === 'mlkit') setPlaying(true)
      })
      .catch(() => setFailed(true))
    return () => {
      done = true
      stop?.()
      // However the scanner closes (a code found, ×, Back), the app is solid again.
      endSeeThrough()
    }
  }, [])

  // The phone's Back button (and Escape on a computer) closes the scanner, which also makes the app solid again.
  useBackButton(onClose)

  return (
    <>
      <DeskScrim className="z-50" />
      {reader === 'mlkit' && <SeeThroughBox boxRef={boxRef} />}
      <div
        className={`scanner-root fixed inset-0 z-50 mx-auto flex md:max-w-app flex-col overflow-y-auto px-page text-ink ${reader === 'mlkit' ? 'bg-transparent' : 'bg-page'} ${deskWindow} desk:h-[38rem]`}
        style={{ paddingTop: 'calc(1rem + env(safe-area-inset-top))', paddingBottom: 'calc(1rem + env(safe-area-inset-bottom))' }}
      >
        <div className="relative z-10 flex items-center justify-between gap-3">
          <h1 className="text-hero font-extrabold tracking-tight">Scan a barcode</h1>
          <button onClick={onClose} aria-label="Close scanner" className="flex size-10 shrink-0 items-center justify-center rounded-control border border-edge bg-card text-xl leading-none text-ink">
            ×
          </button>
        </div>
        <div ref={boxRef} data-reader={reader ?? undefined} className={`relative mt-4 min-h-56 flex-1 overflow-hidden rounded-card border border-line ${reader === 'mlkit' ? 'bg-transparent' : 'bg-page'}`}>
          <video
            ref={videoRef}
            poster={NO_POSTER}
            playsInline
            muted
            onPlaying={() => setPlaying(true)}
            className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-300 ${playing && reader !== 'mlkit' ? 'opacity-100' : 'opacity-0'}`}
          />
          {playing && shown && <Brackets rect={shown} phase={phase} />}
          {!playing && (
            <div role="status" className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-6 text-center text-sm text-ink">
              {failed ? (
                "The camera couldn't start. Type the digits on the barcode below."
              ) : (
                <>
                  <MacroRing className="size-7" />
                  Starting camera…
                </>
              )}
            </div>
          )}
        </div>
        <div className="relative z-10 mt-4 space-y-3">
          {playing && <p className="text-center text-sm text-muted">Point the camera at a barcode. The frame finds it by itself.</p>}
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              if (manual.length >= 6) detectedRef.current(manual)
            }}
          >
            <input
              value={manual}
              onChange={(e) => setManual(e.target.value.replace(/\D/g, ''))}
              inputMode="numeric"
              placeholder="Or type the digits"
              aria-label="Barcode digits"
              className={`${inputClass} min-w-0 flex-1`}
            />
            <Button type="submit" size="md" disabled={manual.length < 6} className="h-auto! shrink-0">
              Look up
            </Button>
          </form>
        </div>
      </div>
    </>
  )
}

/** Four soft corner brackets: resting in the middle, gliding onto a barcode and turning blue, then tight and solid blue once it's read. */
function Brackets({ rect, phase }: { rect: Rect; phase: Phase }) {
  const read = phase === 'read'
  const tone = phase === 'resting' ? 'border-card/90' : 'border-[#2F6FED]'
  const weight = read ? 'border-[4px]' : 'border-[3px]'
  const corner = `absolute size-7 ${tone} ${weight}`
  const inset = read ? 6 : 0
  return (
    <div
      data-phase={phase}
      aria-hidden="true"
      className={`scan-frame pointer-events-none absolute ${phase === 'resting' ? 'scan-breathe' : ''}`}
      style={{ left: rect.x + inset, top: rect.y + inset, width: Math.max(40, rect.w - inset * 2), height: Math.max(32, rect.h - inset * 2) }}
    >
      <span className={`${corner} top-0 left-0 rounded-tl-xl border-r-0 border-b-0`} />
      <span className={`${corner} top-0 right-0 rounded-tr-xl border-b-0 border-l-0`} />
      <span className={`${corner} bottom-0 left-0 rounded-bl-xl border-t-0 border-r-0`} />
      <span className={`${corner} right-0 bottom-0 rounded-br-xl border-t-0 border-l-0`} />
      {read && (
        <span style={{ background: FOUND_BLUE }} className="absolute top-1/2 left-1/2 flex size-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full text-lg font-bold text-card shadow-fab">✓</span>
      )}
    </div>
  )
}
