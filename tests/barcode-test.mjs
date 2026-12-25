// Barcode lookups with real US barcodes and a pretend food database: every barcode form, both databases at once,
// partial products, a slow connection that needs the retry, no connection at all, and never looking up a product twice.
import { PHONE, S, openChrome, wait } from './cdp.mjs'
import { barcodeForms, sameBarcode } from '../src/services/barcodes.ts'

const { send, ev, shot, click, byAria, text, check, finish } = await openChrome(9422, S + '/shots-barcode')
check('every form of a UPC', barcodeForms('016000275287').join() === '016000275287,0016000275287,00016000275287', barcodeForms('016000275287'))
check('every form of an EAN with a leading zero', barcodeForms('0016000275287').includes('016000275287'))
check('leading zeros are ignored when comparing', sameBarcode('00049000028911', '049000028911'))

await send('Emulation.setDeviceMetricsOverride', PHONE)
await send('Page.addScriptToEvaluateOnNewDocument', {
  source: `window.__asked = []; window.__mode = 'ok'; window.__quakerTries = 0; const real = window.fetch.bind(window);
  window.fetch = async (u, o) => { u = String(u); if (/localhost:4179/.test(u)) return real(u, o);
    window.__asked.push(u);
    if (window.__mode === 'down') throw new TypeError('Failed to fetch');
    const J = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } });
    const n = (kcal, p, c, f) => ({ 'energy-kcal_100g': kcal, proteins_100g: p, carbohydrates_100g: c, fat_100g: f });
    if (u.includes('openfoodfacts.org/api/v2/product/')) {
      const code = u.split('/product/')[1].split('.json')[0];
      // Open Food Facts only knows Cheerios by its 13-digit form.
      if (code === '0016000275287') return J({ status: 1, product: { code, product_name: 'Cheerios', brands: 'General Mills', serving_quantity: 28, serving_size: '1 cup (28 g)', nutriments: n(357, 11, 75, 6.4) } });
      // Heinz has no protein listed.
      if (code === '0013000006408') return J({ status: 1, product: { code, product_name: 'Tomato Ketchup', brands: 'Heinz', nutriments: { 'energy-kcal_100g': 100, carbohydrates_100g: 24, fat_100g: 0 } } });
      // Quaker: the first try never answers, the retry does.
      if (code === '0030000010204') { if (window.__quakerTries++ === 0) return new Promise((_, no) => o?.signal?.addEventListener('abort', () => no(new DOMException('slow', 'TimeoutError')))); return J({ status: 1, product: { code, product_name: 'Old Fashioned Oats', brands: 'Quaker', nutriments: n(375, 12.5, 67.5, 6.3) } }) }
      return J({ status: 0 }, 404);
    }
    if (u.includes('/usda/search') && u.includes('barcode=1')) {
      // USDA has Coca-Cola, written with two extra leading zeros.
      if (u.includes('049000028911')) return J({ foods: [{ fdcId: 1, name: 'Coca-Cola', brand: 'Coca-Cola', gtin: '00049000028911', servingGrams: 355, per100g: { calories: 39, protein: 0, carbs: 10.6, fat: 0 } }] });
      return J({ foods: [] });
    }
    return J({ foods: [], products: [] }) }`,
})
await send('Page.navigate', { url: 'http://localhost:4179/' }); await wait(1500)
const foods = () => ev(`new Promise((res)=>{const q=indexedDB.open('food-log-shared');q.onsuccess=()=>{const d=q.result;const g=d.transaction('foods').objectStore('foods').getAll();g.onsuccess=()=>{d.close();res(g.result)}}})`)
const scan = async (code, ms = 1500) => {
  await click('Today'); await click('Barcode'); await wait(500)
  await byAria('Barcode digits', code); await click('Look up'); await wait(ms)
}

await scan('016000275287')
check('Cheerios as a 12-digit UPC is found in its 13-digit form', (await text()).includes('Cheerios'), (await text()).slice(0, 300))
check('its serving size comes too', (await text()).includes('1 cup (28 g)'))
await click('Close')
await ev('window.__asked = []')
await scan('0016000275287')
check('scanned again, in another form, it is already known: no lookup at all', (await text()).includes('Cheerios') && (await ev('window.__asked.length')) === 0, await ev('window.__asked'))
await click('Close')

await scan('049000028911')
check('Coca-Cola is found in USDA, ignoring leading zeros', (await text()).includes('Coca-Cola'))
check('both databases were asked at the same time', (await ev(`window.__asked.some(u=>u.includes('openfoodfacts'))`)) && (await ev(`window.__asked.some(u=>u.includes('barcode=1'))`)))
await click('Close')

await scan('013000006408')
let t = await text()
check('a product with a missing number is still used', t.includes('Tomato Ketchup'), t.slice(0, 300))
check('and says what is missing', t.includes('Not known yet: protein'))
const ketchup = (await foods()).find((f) => f.name === 'Tomato Ketchup')
check('saved for the family, flagged to fill in', ketchup?.shared === true && ketchup.checkLabel?.includes('protein'), ketchup)
await shot('01-partial')
await click('Close')

await scan('030000010204', 13_500)
check('a slow answer gets a retry, and is found', (await text()).includes('Old Fashioned Oats'), (await text()).slice(0, 200))
await click('Close')

await ev(`window.__mode = 'down'`)
await scan('044000032029', 2000)
t = await text()
check('no connection: says it couldn\'t check, not "not found"', t.includes("Couldn't check right now") && !t.includes('Not in the food databases'), t.slice(0, 300))
await shot('02-couldnt-check')
await ev(`window.__mode = 'ok'`)
await click('Try again'); await wait(1500)
check('a real miss goes to the label scan', (await text()).includes('Not in the food databases'))
await click('Close')

const all = await foods()
check('every barcode found is remembered for the family', ['Cheerios', 'Coca-Cola', 'Tomato Ketchup', 'Old Fashioned Oats'].every((n) => all.some((f) => f.name === n && f.barcode && f.shared)), all.map((f) => `${f.name}:${f.barcode}`))
finish()
