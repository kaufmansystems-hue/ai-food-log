import { useEffect, useRef, useState, type ReactNode } from 'react'

/*
 * Calm charts in the Quiet Canvas look, drawn as SVG so they work offline and need no library.
 * Thin marks with rounded tops, hairline grids, a tooltip on tap or hover, and a table of the numbers for every chart.
 * With reduce motion on, nothing animates.
 */

export interface Point {
  /** shown on the axis and in the tooltip */
  label: string
  /** null is a gap: nothing was logged */
  value: number | null
  /** shown in the tooltip under the value */
  detail?: string
  /** a bar's own colour */
  color?: string
}

/** A fixed axis, such as hunger from None to Very. */
export interface Scale {
  max: number
  ticks: number[]
  label: (v: number) => string
}

const H = 168
const PAD = { top: 12, right: 8, bottom: 22, left: 36 }

/** The chart's real width, so marks keep their true sizes at any screen width. */
function useWidth(): [React.RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(320)
  useEffect(() => {
    if (!ref.current) return
    const ro = new ResizeObserver(([e]) => setW(Math.max(200, Math.round(e.contentRect.width))))
    ro.observe(ref.current)
    return () => ro.disconnect()
  }, [])
  return [ref, w]
}

/** Round numbers for the axis, three steps from 0 to just above the highest value. */
function ticks(max: number): number[] {
  if (max <= 0) return [0]
  const raw = max / 3
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw
  return [0, step, step * 2, step * 3]
}

const fmt = (n: number): string => (n >= 10_000 ? `${Math.round(n / 1000)}K` : Math.round(n).toLocaleString())

interface Frame {
  points: Point[]
  target?: number
  unit: string
  children: (x: (i: number) => number, y: (v: number) => number, band: number) => ReactNode
  /** what to say in the tooltip */
  tip: (p: Point) => ReactNode
  name: string
  /** goal lines, lighter than a target */
  lines?: { value: number; label: string }[]
  scale?: Scale
  /** what the tooltip says for a gap */
  empty?: string
  /** the real number at the bottom of the chart; the points are measured from it */
  base?: number
}

/** The shared parts of a chart: axis, grid, target line, the tooltip and the hover layer. */
function Frame({ points, target, unit, children, tip, name, lines = [], scale, empty = 'Nothing logged', base = 0 }: Frame) {
  const [ref, w] = useWidth()
  const [at, setAt] = useState<number | null>(null)
  const values = points.map((p) => p.value ?? 0)
  const max = Math.max(...values, target ?? 0, ...lines.map((l) => l.value), 1)
  const t = scale ? scale.ticks : ticks(max * 1.08)
  const top = scale ? scale.max : t[t.length - 1]
  const plotW = w - PAD.left - PAD.right
  const band = plotW / Math.max(1, points.length)
  const x = (i: number) => PAD.left + band * i + band / 2
  const y = (v: number) => PAD.top + (H - PAD.top - PAD.bottom) * (1 - v / top)
  const labelAt = points.length <= 7 ? points.map((_, i) => i) : [0, Math.floor((points.length - 1) / 2), points.length - 1]

  const pick = (clientX: number, rect: DOMRect) => {
    const i = Math.floor((clientX - rect.left - PAD.left) / band)
    setAt(i >= 0 && i < points.length ? i : null)
  }
  const shown = at !== null ? points[at] : null

  return (
    <div ref={ref} className="relative select-none">
      <svg
        width={w}
        height={H}
        role="img"
        aria-label={name}
        className="block touch-pan-y"
        onPointerMove={(e) => e.pointerType === 'mouse' && pick(e.clientX, e.currentTarget.getBoundingClientRect())}
        onPointerLeave={(e) => e.pointerType === 'mouse' && setAt(null)}
        onPointerDown={(e) => pick(e.clientX, e.currentTarget.getBoundingClientRect())}
      >
        {t.map((v) => (
          <g key={v}>
            <line x1={PAD.left} x2={w - PAD.right} y1={y(v)} y2={y(v)} stroke="var(--color-line)" strokeWidth={1} />
            <text x={PAD.left - 6} y={y(v) + 4} textAnchor="end" className="fill-muted text-[10px] tabular-nums">
              {scale ? scale.label(v) : base ? String(Math.round((v + base) * 10) / 10) : fmt(v)}
            </text>
          </g>
        ))}
        {at !== null && <rect x={PAD.left + band * at} y={PAD.top} width={band} height={H - PAD.top - PAD.bottom} fill="var(--color-soft)" opacity={0.6} />}
        {lines.map((l) => (
          <g key={l.label}>
            <line x1={PAD.left} x2={w - PAD.right} y1={y(l.value)} y2={y(l.value)} stroke="var(--color-muted)" strokeWidth={1} strokeDasharray="3 3" />
            <text x={w - PAD.right} y={y(l.value) - 3} textAnchor="end" className="fill-muted text-[10px]">
              {l.label}
            </text>
          </g>
        ))}
        {children(x, y, band)}
        {target !== undefined && target > 0 && (
          <g>
            <line x1={PAD.left} x2={w - PAD.right} y1={y(target)} y2={y(target)} stroke="var(--color-ink)" strokeWidth={1.5} strokeOpacity={0.55} />
            <text x={w - PAD.right} y={y(target) - 4} textAnchor="end" className="fill-muted text-[10px] font-bold">
              Target {fmt(target + base)}
              {unit === 'g' ? ' g' : ''}
            </text>
          </g>
        )}
        {labelAt.map((i) => (
          <text key={i} x={x(i)} y={H - 6} textAnchor={points.length > 7 ? (i === 0 ? 'start' : i === points.length - 1 ? 'end' : 'middle') : 'middle'} className="fill-muted text-[10px]">
            {points[i].label}
          </text>
        ))}
      </svg>
      {shown && at !== null && (
        <div
          role="status"
          className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 rounded-control border border-line bg-card px-3 py-2 text-xs whitespace-nowrap shadow-toast"
          style={{ left: Math.min(Math.max(x(at), 70), w - 70) }}
        >
          <p className="font-bold">{shown.label}</p>
          {shown.value === null ? <p className="text-muted">{empty}</p> : tip(shown)}
        </div>
      )}
    </div>
  )
}

/** One bar per day from a single baseline, rounded at the top; days over the target are in soft red. */
export function Bars({ points, target, unit, name, overIsBad = true, lines, empty }: { points: Point[]; target?: number; unit: string; name: string; overIsBad?: boolean; lines?: { value: number; label: string }[]; empty?: string }) {
  return (
    <Frame
      points={points}
      target={target}
      unit={unit}
      name={name}
      lines={lines}
      empty={empty}
      tip={(p) => (
        <>
          <p className="tabular-nums">
            {fmt(p.value!)} {unit}
          </p>
          {p.detail && <p className="text-muted">{p.detail}</p>}
        </>
      )}
    >
      {(x, y, band) => {
        const bw = Math.max(2, Math.min(24, band - 2))
        return points.map((p, i) => {
          if (p.value === null || p.value <= 0) return null
          const over = overIsBad && target !== undefined && target > 0 && p.value > target
          const top = y(p.value)
          const h = y(0) - top
          const r = Math.min(4, bw / 2, h)
          const left = x(i) - bw / 2
          // Rounded at the data end, square at the baseline.
          const d = `M${left},${y(0)} V${top + r} Q${left},${top} ${left + r},${top} H${left + bw - r} Q${left + bw},${top} ${left + bw},${top + r} V${y(0)} Z`
          return <path key={i} d={d} className="chart-grow" style={{ animationDelay: `${Math.min(i * 12, 400)}ms` }} fill={p.color ?? (over ? 'var(--color-chart-over)' : 'var(--color-accent)')} />
        })
      }}
    </Frame>
  )
}

/** A smooth curve through the points, broken where there are gaps. */
function curve(pts: [number, number][]): string {
  if (pts.length === 1) return `M${pts[0][0]},${pts[0][1]}`
  let d = `M${pts[0][0]},${pts[0][1]}`
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i]
    const p1 = pts[i]
    const p2 = pts[i + 1]
    const p3 = pts[i + 2] ?? p2
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6]
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6]
    d += ` C${c1[0]},${c1[1]} ${c2[0]},${c2[1]} ${p2[0]},${p2[1]}`
  }
  return d
}

/** Runs of points with no gap in them. */
function runs(points: Point[]): number[][] {
  const out: number[][] = []
  let run: number[] = []
  points.forEach((p, i) => {
    if (p.value === null) {
      if (run.length) out.push(run)
      run = []
    } else run.push(i)
  })
  if (run.length) out.push(run)
  return out
}

/** A 2px line with a soft wash under it and dots on each day; `trend` adds a smoothed line drawn over raw dots. */
export function Line({ points, target, unit, name, trend, fromZero = true, scale, empty }: { points: Point[]; target?: number; unit: string; name: string; trend?: Point[]; fromZero?: boolean; scale?: Scale; empty?: string }) {
  const all = [...points, ...(trend ?? [])].flatMap((p) => (p.value === null ? [] : [p.value]))
  const lo = fromZero ? 0 : Math.floor(Math.min(...all) - 2)
  const shift = (list: Point[]) => list.map((p) => ({ ...p, value: p.value === null ? null : p.value - lo }))
  const shown = shift(points)
  return (
    <Frame
      points={shown}
      target={target !== undefined ? target - lo : undefined}
      unit={unit}
      name={name}
      scale={scale}
      empty={empty}
      base={lo}
      tip={(p) => (
        <>
          <p className="tabular-nums">
            {scale ? scale.label(Math.round(p.value! + lo)) : `${Math.round((p.value! + lo) * 10) / 10} ${unit}`}
          </p>
          {p.detail && <p className="text-muted">{p.detail}</p>}
        </>
      )}
    >
      {(x, y) => {
        const line = trend ? shift(trend) : shown
        return (
          <>
            {!trend &&
              runs(line).map((run) => {
                const pts = run.map((i) => [x(i), y(line[i].value!)] as [number, number])
                const area = `${curve(pts)} L${pts[pts.length - 1][0]},${y(0)} L${pts[0][0]},${y(0)} Z`
                return <path key={`a${run[0]}`} d={area} fill="var(--color-accent)" opacity={0.07} />
              })}
            {runs(line).map((run) => (
              <path key={`l${run[0]}`} d={curve(run.map((i) => [x(i), y(line[i].value!)]))} pathLength={1} className="chart-draw" fill="none" stroke="var(--color-accent)" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
            ))}
            {(trend || shown.length <= 40) && shown.map((p, i) =>
              p.value === null ? null : (
                <circle key={i} cx={x(i)} cy={y(p.value)} r={trend ? 3 : shown.length > 40 ? 2.5 : 4} fill={trend ? 'var(--color-muted)' : 'var(--color-accent)'} stroke="var(--color-card)" strokeWidth={2} />
              ),
            )}
          </>
        )
      }}
    </Frame>
  )
}

/** A ring of shares with 2px gaps, a legend and labels, so colour is never the only clue. */
export function Ring({ parts, center, name }: { parts: { label: string; value: number; color: string; detail: string }[]; center: ReactNode; name: string }) {
  const R = 52
  const C = 2 * Math.PI * R
  const total = parts.reduce((s, p) => s + p.value, 0)
  let start = 0
  return (
    <div className="flex items-center gap-5">
      <svg width={132} height={132} viewBox="0 0 132 132" role="img" aria-label={name} className="shrink-0">
        <circle cx={66} cy={66} r={R} fill="none" stroke="var(--color-line)" strokeWidth={14} />
        {parts.map((p) => {
          const len = (p.value / Math.max(1, total)) * C
          const seg = (
            <circle key={p.label} cx={66} cy={66} r={R} fill="none" stroke={p.color} strokeWidth={14} strokeDasharray={`${Math.max(0, len - 2)} ${C}`} strokeDashoffset={-start} transform="rotate(-90 66 66)" className="chart-ring" />
          )
          start += len
          return seg
        })}
        <foreignObject x={26} y={40} width={80} height={52}>
          <div className="flex h-full flex-col items-center justify-center text-center leading-tight">{center}</div>
        </foreignObject>
      </svg>
      <ul className="min-w-0 space-y-2 text-sm">
        {parts.map((p) => (
          <li key={p.label} className="flex items-center gap-2">
            <span className="size-2.5 shrink-0 rounded-full" style={{ background: p.color }} />
            <span className="font-bold tabular-nums">{p.value}%</span>
            <span className="text-muted">
              {p.label} · {p.detail}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** One square per day, filled when anything was logged. No streaks, no scores. Up to a month reads as a calendar; longer, a week to a column. */
export function Calendar({ days, name }: { days: { date: string; logged: boolean }[]; name: string }) {
  const first = new Date(`${days[0].date}T12:00:00`).getDay()
  // Weeks begin on Sunday.
  const lead = first
  const cells = [...Array.from({ length: lead }, () => null), ...days]
  const asCalendar = days.length <= 31
  const size = asCalendar ? 30 : days.length > 100 ? 10 : 14
  const cell = (c: { date: string; logged: boolean } | null, i: number) =>
    c ? (
      <span key={c.date} title={`${c.date}: ${c.logged ? 'logged' : 'nothing logged'}`} className={`flex items-center justify-center rounded-[4px] text-[10px] tabular-nums ${c.logged ? 'bg-accent text-card' : 'bg-line text-muted'}`}>
        {asCalendar ? Number(c.date.slice(8)) : null}
      </span>
    ) : (
      <span key={`x${i}`} />
    )
  return (
    <div role="img" aria-label={name} className="overflow-x-auto">
      {asCalendar ? (
        <div className="grid w-max gap-[4px]" style={{ gridTemplateColumns: `repeat(7, ${size}px)`, gridAutoRows: `${size}px` }}>
          {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => (
            <span key={`h${i}`} className="flex items-end justify-center text-[10px] text-muted">
              {d}
            </span>
          ))}
          {cells.map(cell)}
        </div>
      ) : (
        <div className="grid w-max grid-flow-col gap-[3px]" style={{ gridTemplateRows: `repeat(7, ${size}px)`, gridAutoColumns: `${size}px` }}>
          {cells.map(cell)}
        </div>
      )}
      <div className="mt-2 flex items-center gap-4 text-xs text-muted">
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-[3px] bg-accent" />
          Logged
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-[3px] bg-line" />
          Nothing logged
        </span>
      </div>
    </div>
  )
}

/** The numbers behind a chart, for anyone who'd rather read them. */
export function Numbers({ rows, head }: { rows: (string | number)[][]; head: string[] }) {
  return (
    <details className="mt-2 text-sm">
      <summary className="cursor-pointer text-xs font-bold text-accent">See the numbers</summary>
      <div className="mt-2 max-h-56 overflow-y-auto">
        <table className="w-full text-left tabular-nums">
          <thead className="text-xs text-muted">
            <tr>
              {head.map((h) => (
                <th key={h} className="py-1 font-medium">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((r, i) => (
              <tr key={i}>
                {r.map((c, j) => (
                  <td key={j} className="py-1">
                    {c}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  )
}
