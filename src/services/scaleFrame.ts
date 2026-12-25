/**
 * Reads one Bluetooth message from an Etekcity ESF-551 scale: 22 bytes, with the weight in grams at 10 to 12,
 * the body resistance in ohms at 13 and 14 (0 when it couldn't be measured), and flags at 19 and 20.
 * Message layout learned from the etekcity_esf551_ble project (MIT License, Copyright (c) 2024 Ron Ben Yosef).
 */
export interface ScaleReading {
  kg: number
  /** only with bare feet, once the scale has measured it */
  ohms?: number
  /** the scale has settled on this weight */
  final: boolean
}

/** Bytes that are the same in every weight message. */
const FIXED: [number, number][] = [
  [0, 0xa5],
  [1, 0x02],
  [3, 0x10],
  [4, 0x00],
  [6, 0x01],
  [7, 0x61],
  [8, 0xa1],
  [9, 0x00],
]
/** The scale holds up to 180 kg. */
const MAX_KG = 200

/** Undefined for anything that isn't a whole weight message. */
export function readFrame(hex: string): ScaleReading | undefined {
  if (!/^[0-9a-f]{44}$/i.test(hex)) return undefined
  const b = Array.from({ length: 22 }, (_, i) => parseInt(hex.slice(i * 2, i * 2 + 2), 16))
  if (FIXED.some(([i, v]) => b[i] !== v)) return undefined
  const kg = (b[10] + b[11] * 256 + b[12] * 65536) / 1000
  if (kg > MAX_KG) return undefined
  const resistance = b[13] + b[14] * 256
  const ohms = b[20] === 1 && resistance > 0 && resistance < 1500 ? resistance : undefined
  // Resistance is only measured once the weight has settled, so having it means settled too.
  return { kg, ...(ohms && { ohms }), final: kg > 0 && (b[19] === 1 || !!ohms) }
}
