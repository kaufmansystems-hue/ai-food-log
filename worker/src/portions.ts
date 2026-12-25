// USDA's common portions, read into plain sizes. Kept apart so tests can use it directly.

export interface RawPortion {
  gramWeight?: number
  amount?: number
  modifier?: string
  portionDescription?: string
  measureUnit?: { name?: string }
}

export interface Portion {
  label: string
  grams: number
}

/** USDA's common portions, such as "1 medium (7\" to 7-7/8\" long)" = 118 g, in plain labels. */
export function portionsOf(raw: { foodPortions?: RawPortion[] }): Portion[] {
  const out: Portion[] = []
  for (const p of raw.foodPortions ?? []) {
    const grams = p.gramWeight
    if (!grams || grams <= 0) continue
    const unit = p.measureUnit?.name && p.measureUnit.name !== 'undetermined' ? p.measureUnit.name : ''
    const what = (p.portionDescription && p.portionDescription !== 'Quantity not specified' ? p.portionDescription : '') || [unit, p.modifier].filter(Boolean).join(' ').trim() || p.modifier || ''
    if (!what) continue
    // Foundation foods put the amount in the description already; SR Legacy keeps it apart.
    const label = /^\d|^½|^¼/.test(what) ? what : `${p.amount && p.amount > 0 ? Math.round(p.amount * 100) / 100 : 1} ${what}`
    if (!out.some((o) => o.label === label)) out.push({ label: label.replace(/\s+/g, ' ').slice(0, 60), grams: Math.round(grams * 10) / 10 })
  }
  return out.slice(0, 8)
}

