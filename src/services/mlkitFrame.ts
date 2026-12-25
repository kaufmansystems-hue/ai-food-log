/**
 * Where ML Kit's barcode corners are on the screen.
 *
 * ML Kit reads a camera picture that is not the screen: it has its own size in the camera's pixels, it may be turned
 * 90° from how the phone is held, and the preview behind the app is scaled to fill the screen with its edges cropped.
 * The screen itself is measured in CSS pixels, which are the phone's pixels divided by its pixel ratio.
 * Everything here is plain arithmetic so it can be tested with made-up numbers.
 */
import { around, type Pt, type Rect } from './scanFrame.ts'

export interface Size {
  w: number
  h: number
}

/** The camera picture's size once turned upright. */
export const uprightSize = (image: Size, rotation: number): Size => (rotation % 180 === 0 ? image : { w: image.h, h: image.w })

/** A point in the camera's own picture, turned upright by `rotation` degrees clockwise (0, 90, 180 or 270). */
export function upright(p: Pt, image: Size, rotation: number): Pt {
  switch (((rotation % 360) + 360) % 360) {
    case 90:
      return { x: image.h - p.y, y: p.x }
    case 180:
      return { x: image.w - p.x, y: image.h - p.y }
    case 270:
      return { x: p.y, y: image.w - p.x }
    default:
      return p
  }
}

/**
 * Camera-picture points (camera pixels) to screen points (CSS pixels). The preview fills the view and is cropped
 * evenly at its edges, like CSS object-fit: cover, and the view is `view` CSS pixels at `ratio` phone pixels each.
 */
export function cameraToView(points: Pt[], image: Size, rotation: number, view: Size, ratio: number): Pt[] {
  const up = uprightSize(image, rotation)
  if (!up.w || !up.h || !view.w || !view.h || !ratio) return []
  const device = { w: view.w * ratio, h: view.h * ratio }
  const scale = Math.max(device.w / up.w, device.h / up.h)
  const dx = (device.w - up.w * scale) / 2
  const dy = (device.h - up.h * scale) / 2
  return points.map((p) => {
    const u = upright(p, image, rotation)
    return { x: (u.x * scale + dx) / ratio, y: (u.y * scale + dy) / ratio }
  })
}

/** The size of picture ML Kit reads from, by default, in the plugin we use (1280 × 720). */
export const MLKIT_PICTURE: Size = { w: 1280, h: 720 }

/**
 * The ways ML Kit's corners can be read, most likely first, as screen points in CSS pixels:
 * 1. the plugin has already placed them on the screen in phone pixels, so only the pixel ratio is left;
 * 2. they are still in the upright camera picture, so the whole conversion is needed.
 * The scanner keeps the first one that lands sensibly in the scan box, and otherwise doesn't move the frame.
 */
export function mlkitCandidates(points: Pt[], view: Size, ratio: number, picture: Size = MLKIT_PICTURE): Pt[][] {
  if (points.length < 2 || !ratio) return []
  const portrait = view.h >= view.w
  const shape = portrait ? { w: Math.min(picture.w, picture.h), h: Math.max(picture.w, picture.h) } : { w: Math.max(picture.w, picture.h), h: Math.min(picture.w, picture.h) }
  return [points.map((p) => ({ x: p.x / ratio, y: p.y / ratio })), cameraToView(points, shape, 0, view, ratio)]
}

/**
 * A frame around these points (already inside the box's own coordinates), or nothing if they look wrong:
 * mostly outside the box, far too small, or far too big. Then the frame stays where it is.
 */
export function sensibleFrame(points: Pt[], box: Size): Rect | undefined {
  if (points.length < 2 || points.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y))) return undefined
  const tight = around(points, 0)
  if (!tight || tight.w < 12 || tight.w > box.w * 1.15 || tight.h > box.h * 1.15) return undefined
  const cx = tight.x + tight.w / 2
  const cy = tight.y + tight.h / 2
  if (cx < 0 || cy < 0 || cx > box.w || cy > box.h) return undefined
  // Most of it must be inside the box.
  const insideW = Math.max(0, Math.min(tight.x + tight.w, box.w) - Math.max(tight.x, 0))
  const insideH = Math.max(0, Math.min(tight.y + Math.max(tight.h, 1), box.h) - Math.max(tight.y, 0))
  if (insideW * insideH < 0.6 * tight.w * Math.max(tight.h, 1)) return undefined
  return around(points)
}
