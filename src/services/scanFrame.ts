/**
 * Where a barcode is on screen. The readers give its corners in the camera picture's own pixels; the picture is
 * scaled to cover the camera box and cropped at the edges, so the points are scaled and shifted the same way.
 */
export interface Pt {
  x: number
  y: number
}
export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

/** Camera-picture points to points in a box the picture covers (CSS object-fit: cover). */
export function toBox(points: Pt[], picture: { w: number; h: number }, box: { w: number; h: number }): Pt[] {
  if (!picture.w || !picture.h) return []
  const scale = Math.max(box.w / picture.w, box.h / picture.h)
  const dx = (box.w - picture.w * scale) / 2
  const dy = (box.h - picture.h * scale) / 2
  return points.map((p) => ({ x: p.x * scale + dx, y: p.y * scale + dy }))
}

/** The smallest rectangle around the points, with a little room so the brackets don't touch the bars. */
export function around(points: Pt[], pad = 10): Rect | undefined {
  if (!points.length) return undefined
  const xs = points.map((p) => p.x)
  const ys = points.map((p) => p.y)
  const x = Math.min(...xs) - pad
  const y = Math.min(...ys) - pad
  return { x, y, w: Math.max(...xs) + pad - x, h: Math.max(...ys) + pad - y }
}

/** A barcode is wide and short; a line of points from ZXing gets a sensible height. */
export function withHeight(r: Rect, min = 48): Rect {
  if (r.h >= min) return r
  const extra = (min - r.h) / 2
  return { ...r, y: r.y - extra, h: min }
}

/** Move part of the way towards the target each frame, so the frame glides and never jitters. */
export const ease = (from: Rect, to: Rect, t = 0.35): Rect => ({ x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t, w: from.w + (to.w - from.w) * t, h: from.h + (to.h - from.h) * t })

/** The resting hint in the middle of the box. */
export const resting = (box: { w: number; h: number }): Rect => {
  const w = Math.min(box.w * 0.72, 300)
  const h = Math.min(box.h * 0.34, 140)
  return { x: (box.w - w) / 2, y: (box.h - h) / 2, w, h }
}
