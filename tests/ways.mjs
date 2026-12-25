// Where things live in the app, for every test's click(). When a button isn't on the screen, this goes to where it is:
// Search and My foods are under the three dots, one-tap foods and the typed list are in Log food, and each setting
// has its own page. A test still has to find the real button at the end of it.
import { readFileSync } from 'node:fs'

/** The only colors allowed on screen, read from the design itself: "r,g,b" to its name. Black is the dimmed page behind a sheet. */
export const PALETTE = Object.fromEntries([['0,0,0', 'scrim'], ...[...readFileSync(new URL('../src/theme.css', import.meta.url), 'utf8').matchAll(/--g-([a-z-]+): *#([0-9a-f]{6})/g)].map(([, name, hex]) => [[0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(), name])])

const pause = (ms) => new Promise((r) => setTimeout(r, ms))

/** Meals on Today start open, so a test can see each food. */
export const OPEN_MEALS = `try{if(localStorage.getItem('food-log-meals-open')===null)localStorage.setItem('food-log-meals-open','breakfast,lunch,dinner,snack')}catch{}`

/** Old names for buttons that have a new one. */
const RENAMED = {
  'Shared secret': 'App password',
  'Close chat': 'Back',
  'Open chat': 'Log food',
}
const HOME = {
  'My Foods': 'My foods, meals and recipes',
  Foods: 'My foods, meals and recipes',
  Search: 'Find a food',
  Select: 'Select foods',
  Eaten: 'Show eaten, not left',
  Remaining: "Show what's left",
  'Save as meal': 'Save as a meal',
  'How much can I have?': 'How much can I have?',
  'Log weight': 'Log weight',
  'Copy yesterday': 'Copy yesterday',
  'Vitamins & minerals': 'Vitamins and pills',
}
const WAYS = { 'Scan': 'Barcode',  'Quick add': 'Type just the numbers', 'Nutrition label': 'Scan a label', 'Recipe URL or text': 'Recipe from a link', 'Food search': 'Find a food' }

export function makeWays(ev) {
  const press = async (name, exact = true) => {
    const ok = await ev(`(()=>{const q=${JSON.stringify(name)},ex=${exact};const t=b=>(b.getAttribute('aria-label')||b.innerText).trim();const b=[...document.querySelectorAll('button')].reverse().find(b=>ex?t(b)===q:t(b).includes(q));if(!b||b.disabled)return false;b.click();return true})()`)
    if (ok) await pause(350)
    return ok
  }
  const here = (name) => ev(`[...document.querySelectorAll('button')].some(b=>(b.getAttribute('aria-label')||b.innerText).trim()===${JSON.stringify(name)})`)
  /** Back out of whatever is open on top, to Today. */
  const home = async () => {
    for (let i = 0; i < 6; i++) {
      if (await press('Today')) break
      if (!(await ev(`(()=>{const b=[...document.querySelectorAll('button')].reverse().find(b=>/^(Back|Close)\\b/.test(b.getAttribute('aria-label')||''));if(!b)return false;b.click();return true})()`))) break
      await pause(350)
    }
  }
  const ways = async () => {
    // From another day's food, stay on that day.
    if (!(await here('Log food'))) await home()
    await press('Log food')
    if (await here('More ways')) { await press('More ways'); await press('Write a list and check it') }
  }
  /** Goes to where `name` is and presses it. False when it isn't anywhere known. */
  const walk = async (name, exact = true) => {
    if (RENAMED[name] && (await press(RENAMED[name]))) return true
    if (name === 'Today') { await home(); return !(await here('Log it')) }
    if (name === 'Ways to log') { await ways(); return true }
    if (name === 'Settings' || name === 'Fasting' || name === 'Progress' || name === 'Log food') { await home(); return press(name) }
    // On a computer, My foods and Find a food are in the side panel.
    if (HOME[name] && (await ev(`!!document.querySelector('aside')`))) { const side = { Search: 'Find a food', 'My Foods': 'My foods', Foods: 'My foods' }[name]; if (side && (await press(side))) return true }
    if (HOME[name]) { await home(); return (await press('More options')) && press(HOME[name]) }
    // Drinks and electrolytes are one tap in, on Fasting.
    if (/^(Log (Water|Sparkling water|Black coffee|Tea|Bone broth)|Electrolytes: )/.test(name) && (await press('Drinks and salt', false))) return press(name)
    if (name === 'Previous day' || name === 'Next day') {
      return ev(`(()=>{const all=[...document.querySelectorAll('[aria-label="Week"] button')];const at=all.findIndex(b=>b.getAttribute('aria-current')==='date');const b=all[at${name === 'Next day' ? '+' : '-'}1];if(at<0||!b)return false;b.click();return true})()`)
    }
    if (WAYS[name]) return (await press(WAYS[name], false)) || (await ways(), press(WAYS[name], false))
    // Settings: open each page until the button turns up.
    await press('Back to Settings')
    if (await press(name, exact)) return true
    if (await ev(`document.querySelector('main h1')?.innerText==='Settings'`)) {
      const rows = await ev(`[...document.querySelectorAll('main ul button[aria-label]')].map(b=>b.getAttribute('aria-label'))`)
      for (const row of rows) {
        // These two change something as soon as they're pressed.
        if (row === 'Open the app on' || row === 'Learn my habits') continue
        if (!(await press(row))) continue
        await pause(250)
        if (await press(name, exact)) return true
        await press('Back to Settings')
      }
    }
    // One-tap foods, saved meals and their Manage buttons are in Log food on the phone.
    if ((await here('Log food')) && !(await ev(`!!document.querySelector('[role=dialog]')`))) {
      await ways()
      return press(name, exact)
    }
    return false
  }
  /** Before a test uses the box for a list of foods: open the page it's on, if it isn't showing. */
  let opening = false
  const ready = async (expr) => {
    if (opening || !/(input|textarea)\[(placeholder|aria-label)=\\?"What did you eat\?\\?"\]/.test(expr)) return
    opening = true
    try {
      if (!(await ev(`!!document.querySelector('input[aria-label="What did you eat?"]')`))) await ways()
    } finally { opening = false }
  }
  /** Each setting has its own page: open the one with this field. */
  const settingsPage = async (page) => {
    if (!(await ev(`document.querySelector('main h1')?.innerText==='Settings'`))) await walk('Settings')
    return press(page)
  }
  return { walk, settingsPage, ready, press, home, open: ways }
}
