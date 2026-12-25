/**
 * Barcode lookups that don't give up too early. The same product's code can be written as 12 digits (UPC-A),
 * 13 (EAN, often with a leading zero) or 14, so every form is tried, in both food databases at once, each given
 * about 12 seconds and one retry. "Not in the databases" is told apart from "couldn't check right now".
 */
import type { Food, Per100g } from './db.ts'

export const BARCODE_TIMING = { wait: 12_000, retries: 1 }

/** The checking couldn't be done, so it isn't known whether the product exists. */
export class BarcodeUnreachable extends Error {
  constructor() {
    super("Couldn't check right now (slow or no connection). Try again.")
  }
}

export const stripZeros = (code: string): string => code.replace(/\D/g, '').replace(/^0+/, '')

/** Every common form of a barcode: as scanned, then 12, 13 and 14 digits. */
export function barcodeForms(code: string): string[] {
  const digits = code.replace(/\D/g, '')
  const core = stripZeros(digits)
  const forms = [digits, ...[12, 13, 14].map((n) => (core.length <= n ? core.padStart(n, '0') : ''))].filter(Boolean)
  return [...new Set(forms)]
}

export const sameBarcode = (a?: string, b?: string): boolean => !!a && !!b && stripZeros(a) === stripZeros(b)

/** Run one check, allowing it the full wait and one retry. Throws only if every try failed to get an answer. */
export async function patiently<T>(check: (signal: AbortSignal) => Promise<T>): Promise<T> {
  let last: unknown
  for (let i = 0; i <= BARCODE_TIMING.retries; i++) {
    try {
      return await check(AbortSignal.timeout(BARCODE_TIMING.wait))
    } catch (e) {
      last = e
    }
  }
  throw last
}

/** A product with some numbers missing is still used: they count as 0 and are flagged so the label scan can fill them in. */
export function withMissing(food: Food, missing: (keyof Per100g)[]): Food {
  return missing.length ? { ...food, checkLabel: [...new Set([...(food.checkLabel ?? []), ...missing])] } : food
}
