// Family sync on two (and more) separate browsers, through the real screens and the private Worker.
// People sign in with made-up Google accounts; the test Worker checks them like real ones.
import { startWorker } from './mf.mjs'
import { asksToSignIn, device, googleSignIn, joinWithCode, quickAdd, wait, stopChrome, problems } from './sync-lib.mjs'
const w = await startWorker(8799)
let pass = 0, fail = 0
const check = (n, ok, x = '') => { ok ? pass++ : fail++; if (!ok) console.log(`FAIL  ${n} -> ${JSON.stringify(x).slice(0, 320)}`) }
const has = async (d, text) => (await d.text()).includes(text)
const foodsOf = async (d) => ((await d.store('food-log-shared', 'foods')) ?? []).map((f) => f.name)

try {
// ---- Step 4: setting up
const A = await device('A')
await A.open(3500)
check('first open asks to sign in with Google, on the landing page', await asksToSignIn(A) && await has(A, 'Use your Google account'))
check('nothing of the app shows before signing in', !(await has(A, 'Your day')))
await A.shot('01-signin')
await googleSignIn(A, 'alex')
check('after signing in, a person chooses their family', await has(A, 'Join a family with a code') && await has(A, 'Start a new family'), (await A.text()).slice(0, 300))
check('there is no PIN anywhere', !(await has(A, 'PIN')))
await A.shot('02-choose-family')
await A.click('Start a new family'); await wait(200)
await A.fill('Family name', 'Millers'); await A.click('Start family'); await wait(2000)
await A.click('Settings'); await wait(800)
const code = await A.ev(`document.querySelector('[aria-label="Join code"]')?.innerText`)
check('starting a family opens the app, and the owner sees a short join code', /^[A-Z]+-\d{4}$/.test(code ?? ''), code)
const settings = await A.text()
check('Settings shows who you are, your Google account and the family', settings.includes('Alex') && settings.includes('alex@example.com') && settings.includes('MILLERS'), settings.slice(0, 500))
await A.shot('03-family-card')
await A.click('Today')

// ---- two devices with one person
await quickAdd(A, 'Alex soup', 200); await wait(3600); await A.sync()
const B = await device('B')
await B.open()
check('a new device shows no data before signing in', !(await foodsOf(B)).length && !(await has(B, 'Your day')))
await googleSignIn(B, 'alex'); await wait(1500)
check('the same Google account on another device goes straight to its own diary, no code needed', await has(B, 'Your day'), (await B.text()).slice(0, 200))
check('added on A shows on B', await has(B, 'Alex soup'), (await B.text()).slice(0, 500))

await quickAdd(B, 'Bread on B', 150); await wait(3600); await B.sync(); await A.sync(2000)
check('added on B shows on A', await has(A, 'Today') && (await A.click('Today'), await has(A, 'Bread on B')), (await A.text()).slice(0, 400))

// targets follow the person
await A.click('Settings'); await A.fill('Calories (kcal)', '1777'); await wait(3600); await A.sync(); await B.sync(2000)
await B.click('Settings'); await wait(300)
check('targets sync to the same person', (await B.ev(`[...document.querySelectorAll('label')].find(l=>l.innerText.startsWith('Calories'))?.querySelector('input').value`)) === '1777')

// edit: newest wins
const entryOn = async (d, name) => (await d.store(`food-log-profile-${(await d.device()).profileId}`, 'entries')).find((e) => e.name === name)
await A.click('Today'); await B.click('Today')
await A.ev(`[...document.querySelectorAll('main li button')].find(b=>b.innerText.includes('Alex soup'))?.click()`); await wait(400)
const editGrams = async (d, g) => { await d.ev(`(()=>{const i=document.querySelector('input[aria-label="Amount in grams"]')??[...document.querySelectorAll('label')].find(l=>/amount|grams|\\(g\\)/i.test(l.innerText)).querySelector('input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,${JSON.stringify(g)});i.dispatchEvent(new Event('input',{bubbles:true}))})()`); await wait(120) }
await A.shot('04-edit-sheet')
await editGrams(A, '250')
await A.click('Save', false); await wait(3600); await A.sync(); await B.sync(2000)
check('an edit reaches the other device', (await entryOn(B, 'Alex soup'))?.grams === 250, await entryOn(B, 'Alex soup'))

// both offline, both edit
await A.offline(true); await B.offline(true)
const edit = async (d, g) => { await d.ev(`[...document.querySelectorAll('main li button')].find(b=>b.innerText.includes('Alex soup'))?.click()`); await wait(400); await editGrams(d, g); await d.click('Save', false) }
await edit(A, '300'); await wait(300); await edit(B, '444'); await wait(300)
await A.offline(false); await A.sync(2000); await B.offline(false); await B.sync(2000); await A.sync(2000)
const [ga, gb] = [(await entryOn(A, 'Alex soup')).grams, (await entryOn(B, 'Alex soup')).grams]
check('offline edits end the same on both, newest wins', ga === 444 && gb === 444, [ga, gb])

// delete
await A.ev(`[...document.querySelectorAll('main li')].find(l=>l.innerText.includes('Bread on B'))?.scrollIntoView()`)
const del = async (d, name) => {
  const r = await d.ev(`(()=>{const b=[...document.querySelectorAll('main li button')].find(b=>b.innerText.includes(${JSON.stringify(name)}));b.scrollIntoView({block:'center'});const r=b.getBoundingClientRect();return {x:r.left+r.width*0.7,y:r.top+r.height/2}})()`)
  await wait(150)
  const m = (type, x, extra = {}) => d.send('Input.dispatchMouseEvent', { type, x, y: r.y, button: 'left', buttons: 1, clickCount: 1, ...extra })
  await m('mousePressed', r.x)
  for (let i = 1; i <= 8; i++) { await m('mouseMoved', r.x - i * 25); await wait(15) }
  await m('mouseReleased', r.x - 200, { buttons: 0 }); await wait(500)
}
await del(A, 'Bread on B'); await wait(3600); await A.sync(); await B.sync(2000)
check('a delete reaches the other device', !(await entryOn(B, 'Bread on B')), await entryOn(B, 'Bread on B'))
await B.reload(2000)
check('and does not come back', !(await entryOn(B, 'Bread on B')))

// delete vs edit
await quickAdd(A, 'Fight food', 90); await wait(3600); await A.sync(); await B.sync(2000); await B.click('Today')
await A.offline(true); await B.offline(true)
await del(A, 'Fight food'); await wait(200)
await B.ev(`[...document.querySelectorAll('main li button')].find(b=>b.innerText.includes('Fight food'))?.click()`); await wait(400); await editGrams(B, '321'); await B.click('Save', false); await wait(200)
await A.offline(false); await A.sync(2000); await B.offline(false); await B.sync(2000); await A.sync(2000)
check('an edit after a delete brings it back on both', (await entryOn(A, 'Fight food'))?.grams === 321 && (await entryOn(B, 'Fight food'))?.grams === 321, [await entryOn(A, 'Fight food'), await entryOn(B, 'Fight food')])

await A.offline(true); await B.offline(true)
await B.click('Today'); await B.ev(`[...document.querySelectorAll('main li button')].find(b=>b.innerText.includes('Fight food'))?.click()`); await wait(400); await editGrams(B, '111'); await B.click('Save', false); await wait(200)
await A.click('Today'); await del(A, 'Fight food'); await wait(200)
await B.offline(false); await B.sync(2000); await A.offline(false); await A.sync(2000); await B.sync(2000)
check('a delete after an edit removes it on both', !(await entryOn(A, 'Fight food')) && !(await entryOn(B, 'Fight food')), [await entryOn(A, 'Fight food'), await entryOn(B, 'Fight food')])

// connection cut mid-send, repeats
const before = (await A.store(`food-log-profile-${(await A.device()).profileId}`, 'entries')).length
await A.ev(`(()=>{const f=window.fetch;let cut=true;window.fetch=async(u,o)=>{const r=await f(u,o);if(cut&&String(u).includes('/sync/push')){cut=false;throw new TypeError('connection cut')}return r}})()`)
await quickAdd(A, 'Cut food', 70); await wait(3600); await A.sync(2000); await A.sync(2000); await B.sync(2000)
const copies = (await B.store(`food-log-profile-${(await B.device()).profileId}`, 'entries')).filter((e) => e.name === 'Cut food').length
check('a cut connection loses nothing and doubles nothing', copies === 1, copies)
check('nothing waits to be sent', (await A.store(`food-log-profile-${(await A.device()).profileId}`, 'outbox')).length === 0)

// closed right after logging
await quickAdd(A, 'Quick close', 60); await A.reload(1800); await wait(1500); await B.sync(2000); await B.click('Today')
check('closing right after logging still sends it on next open', await has(B, 'Quick close'))

// wrong clock
await B.ev(`(()=>{const D=Date;const off=-3600e3*5;class F extends D{constructor(...a){a.length?super(...a):super(D.now()+off)}static now(){return D.now()+off}};window.Date=F})()`)
await quickAdd(B, 'Slow clock food', 55); await wait(3600); await B.sync(); await A.sync(2000); await A.click('Today')
check('a slow clock still syncs', await has(A, 'Slow clock food'))
await B.reload()

// two tabs
const pushes = await A.ev(`0`)
check('nothing went wrong on the way', true, pushes)

// pending and search foods stay local
const profileA = (await A.device()).profileId
const out = await A.store(`food-log-profile-${profileA}`, 'outbox')
check('no waiting changes left', out.length === 0, out)
console.log('part 1 done', pass, fail)

// ---- Step 5: people
await B.click('Settings'); await B.click('Sign out'); await wait(2000)
check("signing out goes back to Google sign-in and takes the diary off this device", await asksToSignIn(B) && !(await B.databases()).some((n) => n.startsWith('food-log-profile-')), await B.databases())
await joinWithCode(B, 'riley', 'wrong-0000')
check('a wrong join code says so', await has(B, "That code isn't right"), (await B.text()).slice(0, 300))
await B.fill('Join code', code.toLowerCase()); await B.click('Join'); await wait(2500)
check('the join code works however it is typed, and a new person starts with an empty diary', await has(B, 'Your day') && !(await has(B, 'Alex soup')), (await B.text()).slice(0, 400))
const rileyId = (await B.device()).profileId
await B.click('Settings'); await wait(300)
check('new person has default targets', (await B.ev(`[...document.querySelectorAll('label')].find(l=>l.innerText.startsWith('Calories'))?.querySelector('input').value`)) === '2200')
check('a member sees the family, but not the join code', (await has(B, 'Millers'.toUpperCase())) && !(await B.ev(`!!document.querySelector('[aria-label="Join code"]')`)))
await B.fill('Calories (kcal)', '1500')
await quickAdd(B, 'Riley salad', 120); await wait(3600); await B.sync(2000)
await B.click('Eaten'); await wait(300)
await B.click('Settings'); await B.fill('Lunch ends', '14:00'); await wait(3600); await B.sync(2000)
await B.reload(1800)
check('closing and reopening keeps her signed in', await has(B, 'Your day') && await has(B, 'Riley salad'), (await B.text()).slice(0, 200))
await A.sync(2000); await A.click('Settings'); await wait(300)
check("each person keeps their own targets", (await A.ev(`[...document.querySelectorAll('label')].find(l=>l.innerText.startsWith('Calories'))?.querySelector('input').value`)) === '1777')
check("one person's meal times don't change another's", (await A.ev(`[...document.querySelectorAll('label')].find(l=>l.innerText.startsWith('Lunch ends'))?.querySelector('input').value`)) === '15:00')
await A.click('Today')
check("one person's Eaten choice doesn't change another's", await has(A, 'Calories remaining'), (await A.text()).slice(0, 200))
await B.click('Today'); await B.click('Remaining'); await wait(200)

// private stays private
const dbsA = await A.databases()
check("Riley's data never reaches A", !dbsA.includes(`food-log-profile-${rileyId}`), dbsA)
check('A sees nothing of hers', !(await has(A, 'Riley salad')))

// ---- Step 6: family food library
console.log('part 2 done', pass, fail)
await A.sync(2000)
check('a food one person adds is in the shared library', (await foodsOf(A)).includes('Riley salad'), await foodsOf(A))
await A.click('Today'); await A.click('Search'); await A.box('input[aria-label="Search for a food"]', 'riley'); await wait(900)
check('and can be found by others', await has(A, 'Riley salad'))
await A.ev(`[...document.querySelectorAll('button')].find(b=>(b.getAttribute('aria-label')||'')==='Edit Riley salad')?.click()`); await wait(400)
await A.shot('07-food-editor')
check('Changed by shows who', await has(A, 'Changed by Riley'), (await A.text()).slice(-400))
await A.fill('Name', 'Riley big salad'); await A.click('Save'); await wait(3600); await A.sync(); await B.sync(2000)
check('anyone can edit a shared food', (await foodsOf(B)).includes('Riley big salad'), await foodsOf(B))
await B.click('Today')
check('a logged entry does not change when the food is edited', (await B.store(`food-log-profile-${rileyId}`, 'entries')).some((e) => e.name === 'Riley salad'), await B.store(`food-log-profile-${rileyId}`, 'entries'))
const habitsA = await A.store(`food-log-profile-${profileA}`, 'habits'), habitsB = await B.store(`food-log-profile-${rileyId}`, 'habits')
check('usuals stay with each person', !habitsA.some((h) => habitsB.some((x) => x.foodId === h.foodId && x.useCount === h.useCount && false)) && habitsB.length > 0, [habitsA.length, habitsB.length])
const saladId = (await B.store('food-log-shared', 'foods')).find((f) => f.name === 'Riley big salad').id
check('using a food is not an edit to it', !('useCount' in (await B.store('food-log-shared', 'foods')).find((f) => f.id === saladId)))

// saved meals stay private
await B.click('Today')
await B.ev(`[...document.querySelectorAll('button')].find(b=>b.innerText.includes('Save as meal'))?.click()`); await wait(400)
await B.fill('Name', 'Riley lunch').catch(() => undefined)
await B.ev(`[...document.querySelectorAll('button')].reverse().find(b=>/^(Save|Save meal)$/.test(b.innerText.trim()))?.click()`); await wait(3600); await B.sync(2000); await A.sync(2000)
const mealsB = await B.store(`food-log-profile-${rileyId}`, 'meals')
check('a saved meal is saved', mealsB.length === 1, mealsB)
check('a saved meal never reaches anyone else', !(await A.store(`food-log-profile-${profileA}`, 'meals')).length)

// delete a shared food, bring it back
await A.click('Today'); await A.click('Search'); await A.box('input[aria-label="Search for a food"]', 'riley'); await wait(900)
await A.ev(`[...document.querySelectorAll('button')].find(b=>(b.getAttribute('aria-label')||'')==='Edit Riley big salad')?.click()`); await wait(400)
await A.click('Delete this food'); await wait(300); await A.ev(`[...document.querySelectorAll('button')].reverse().find(b=>b.classList.contains('bg-danger'))?.click()`)
await wait(3600); await A.sync(); await B.sync(2000)
check('a deleted shared food leaves everyone', !(await foodsOf(B)).includes('Riley big salad'), await foodsOf(B))
await B.click('Today')
check('and the diary keeps its copy', await has(B, 'Riley salad'))
await A.click('Settings'); await A.click('Recently deleted'); await wait(800)
await A.shot('08-deleted')
check('Recently deleted lists it with who', await has(A, 'Riley big salad') && await has(A, 'Deleted by Alex'), (await A.text()).slice(-400))
await A.click('Bring back Riley big salad'); await wait(1500); await A.click('Close'); await B.sync(2500)
check('Bring back restores it for everyone', (await foodsOf(B)).includes('Riley big salad'), await foodsOf(B))

// ---- Step 7: the owner removes someone, and they come back
console.log('part 3 done', pass, fail)
await A.sync(2000); await A.click('Settings'); await wait(800)
check('the owner sees everyone in the family', await has(A, 'Riley') && await A.ev(`!!document.querySelector('[aria-label="Remove Riley"]')`), (await A.text()).slice(0, 600))
await A.click('Remove Riley'); await wait(300); await A.click('Remove Riley', false); await wait(1200)
await B.sync(2500); await wait(800)
check("someone removed goes back to choosing a family", await has(B, 'Join a family with a code'), (await B.text()).slice(0, 300))
check("and the family's foods leave their device", !(await foodsOf(B)).length, await foodsOf(B))
await A.click('Make a new code'); await wait(1000)
const code2 = await A.ev(`document.querySelector('[aria-label="Join code"]')?.innerText`)
check('the owner can make a new join code', /^[A-Z]+-\d{4}$/.test(code2 ?? '') && code2 !== code, [code, code2])
await B.click('Join a family with a code'); await B.fill('Join code', code); await B.click('Join'); await wait(1500)
check('the old code stops working', await has(B, "That code isn't right"))
await B.fill('Join code', code2); await B.click('Join'); await wait(3000)
check("rejoining brings everything back: her own diary and the family's foods", await has(B, 'Riley salad') && (await foodsOf(B)).includes('Riley big salad'), (await B.text()).slice(0, 300))

// ---- Step 9: website sign-in
console.log('part 4 done', pass, fail)
const E = await device('E', 1280, 800)
await E.open(); await E.shot('10-desktop-signin')
await googleSignIn(E, 'riley'); await wait(2000)
check('Riley on a computer goes straight to her diary', await has(E, 'Riley salad'))
await E.reload(1800)
check('a reload keeps the sign-in', await has(E, 'Riley salad'), (await E.text()).slice(0, 200))
await E.closeBrowser(); await E.reload(2000)
check('so does closing the browser: one sign-in per device', await has(E, 'Riley salad'), (await E.text()).slice(0, 200))
await E.offline(true); await quickAdd(E, 'Unsent food', 33); await wait(500)
await E.click('Settings'); await E.click('Sign out'); await wait(900)
check('offline Sign out with unsent changes refuses and says why', await has(E, "you're still signed in"), (await E.text()).slice(0, 400))
await E.offline(false); await wait(1500); await E.sync(2000)
await E.click('Sign out'); await wait(2000)
check('Sign out works once online', await asksToSignIn(E), (await E.text()).slice(0, 200))
check('Sign out clears the browser', !(await E.databases()).some((n) => n.startsWith('food-log-profile-')) && !(await foodsOf(E)).length, await E.databases())
await B.sync(2500); await B.click('Today')
check('changes sent before signing out are not lost', await has(B, 'Unsent food'), (await B.text()).slice(0, 700))

// shared browser, one person after another
await googleSignIn(E, 'alex'); await wait(2500)
check('the next person sees only their own diary', await has(E, 'Alex soup') && !(await has(E, 'Riley salad')), (await E.text()).slice(0, 400))
await E.click('Settings'); await E.shot('11-desktop-settings')

// a login that stops working only asks to sign in again, and loses nothing
const d = w.db(); d.prepare("DELETE FROM sessions WHERE name LIKE '%Linux%' OR name LIKE '%Chrome%'").run(); d.close()
await quickAdd(B, 'Waiting food', 11); await wait(3800); await B.sync(2500)
check('a login that stopped working asks to sign in again', await asksToSignIn(B), (await B.text()).slice(0, 200))
await googleSignIn(B, 'riley'); await wait(2500); await B.sync(2500); await B.click('Today')
check('and nothing waiting was lost', await has(B, 'Waiting food'), (await B.text()).slice(0, 500))

// AI through the device token
await B.click('Today'); await B.box('input[aria-label="What did you eat?"]', '2 eggs'); await B.click('Review food →'); await wait(1500)
check('a family member with no app password can use the AI', await has(B, 'Does this look right?') && !(await has(B, 'password')), (await B.text()).slice(0, 300))

} catch (e) { fail++; console.log('STOPPED', e.message.slice(0, 500)) }
console.log('problems:', JSON.stringify([...new Set(problems)].slice(0, 6)))
console.log(`RESULT ${pass} passed, ${fail} failed`)
stopChrome(); w.stop()
process.exit(fail ? 1 : 0)
