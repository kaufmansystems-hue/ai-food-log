/**
 * The loading words: the one place for the word list, the six ways words change, and the timing.
 * To add words, add them to WORDS. Each word gets "…" after it on screen, so don't type one.
 */
export const WORDS = [
  'Simmering', 'Marinating', 'Whisking', 'Kneading', 'Sautéing', 'Caramelizing', 'Braising', 'Julienning',
  'Proofing the dough', 'Folding in gently', 'Deglazing', 'Zesting', 'Plating', 'Taste-testing', 'Preheating',
  'Weighing the oats', 'Counting sprinkles', 'Tallying macros', 'Measuring by the pinch', 'Consulting the spice rack',
  'Sorting the peas', 'Peeling the carrots', 'Buttering the toast', 'Cracking the eggs',
  'Discombobulating', 'Ruminating', 'Percolating', 'Cogitating', 'Contemplating carbs', 'Deliberating',
  'Fermenting thoughts', 'Recalibrating', 'Harmonizing flavors', 'Noodling',
  'Nibbling', 'Munching', 'Snacking on data', 'Bothering the broccoli', 'Negotiating with the avocado',
  'Herding blueberries', 'Befriending the bagel', 'Waking up the yogurt', 'Asking the fridge politely', 'Tickling the turnips',
]

/** The six ways a word can change. One is picked at random for each wait and kept until it ends. */
export const TRANSITIONS = ['fade', 'slot', 'blur', 'type', 'cascade', 'scramble'] as const
export type Transition = (typeof TRANSITIONS)[number]

export const TRANSITION_NAMES: Record<Transition, string> = {
  fade: 'Fade and rise',
  slot: 'Slot roll',
  blur: 'Soft blur',
  type: 'Typewriter',
  cascade: 'Letter cascade',
  scramble: 'Scramble',
}

/** Timing, in milliseconds, as in reference/loading-words.html. */
export const TIMING = {
  /** Nothing shows for waits shorter than this. */
  showAfter: 500,
  /** How long a word stays before it leaves. */
  hold: 1900,
  /** How long the leaving animation of fade, slot and blur takes. */
  leave: 380,
  /** With reduce motion on, words just change this often. */
  still: 2200,
  cascadeIn: 35,
  cascadeOut: 15,
  cascadeLeave: 300,
  typeIn: 55,
  typeHold: 1300,
  typeOut: 25,
  typeGap: 200,
  scrambleSteps: 18,
  scrambleStep: 45,
  scrambleHold: 1700,
}

export const pickTransition = (random = Math.random): Transition => TRANSITIONS[Math.floor(random() * TRANSITIONS.length)]

/** Words in random order, with no repeats until every word has been shown. */
export function wordPicker(words: readonly string[] = WORDS, random = Math.random): () => string {
  let bag: string[] = []
  let last: string | undefined
  return () => {
    if (!bag.length) {
      bag = words.slice()
      for (let i = bag.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1))
        ;[bag[i], bag[j]] = [bag[j], bag[i]]
      }
      // A new round never starts with the word that just showed.
      if (bag.length > 1 && bag[bag.length - 1] === last) [bag[0], bag[bag.length - 1]] = [bag[bag.length - 1], bag[0]]
    }
    last = bag.pop()!
    return last
  }
}

export const reduceMotion = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
