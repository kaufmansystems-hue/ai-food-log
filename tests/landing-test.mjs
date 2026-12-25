// The landing page, through a real browser and a private test Worker: visitors who aren't signed in see it first,
// it looks exactly like the approved design, it fits phone screens, its buttons go to the right places,
// and "Send my idea" saves ideas that only the main account sees in Settings.
// Since the approved design, the owner asked for (2026-12-03): real sample numbers instead of [kcal] and [X g], the message box and chips
// at the top opening sign-in, a working Chat | Classic switch, "Type your idea first." for an empty idea, a tidier phone layout
// (one-row menu, no dotted lines, one card per row) and share-preview tags.
import { readFileSync } from 'node:fs'
import { startWorker } from './mf.mjs'
import { S, device, googleSignIn, wait, stopChrome, problems } from './sync-lib.mjs'
import { OLD, seedOldFamily } from './oldfamily.mjs'
const w = await startWorker(8799)
// The family from before Google sign-in (made-up people). Alex moves his old main profile to Google, so he owns it.
seedOldFamily(w)
let pass = 0, fail = 0
const check = (n, ok, x = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : ' -> ' + JSON.stringify(x).slice(0, 400)}`) }
const ROOT = 'http://localhost:4178'
const go = async (d, url, ms = 2500) => { await d.send('Page.navigate', { url }); await wait(ms) }
const ideas = () => { const db = w.db(); const r = db.prepare('SELECT text, profile_name FROM ideas ORDER BY created_at').all(); db.close(); return r }
const shot = async (d, clip) => (await d.send('Page.captureScreenshot', { format: 'png', ...(clip && { clip: { ...clip, scale: 1 } }) })).result.data
const fontsReady = (d) => d.ev('document.fonts.ready.then(() => document.fonts.size)')

try {
  // ---------- First visit, not signed in ----------
  const A = await device('A', 1280, 900)
  await go(A, `${ROOT}/`, 3500)
  check('a visitor who is not signed in sees the landing page first', (await A.ev('location.pathname')) === '/landing.html' && (await A.text()).includes('Just a conversation.'), await A.ev('location.href'))
  check('its title is the new chat-first one', (await A.ev('document.title')) === 'Fuel Log — No tabs. No forms. Just a conversation.')

  // ---------- Exactly the approved design ----------
  // The approved file, as the owner uploaded it, opened in the same browser at the same size.
  const D = await device('D', 1280, 900)
  await go(D, `file://${process.env.REPO}/reference/landing/landing.html`, 2500)
  await fontsReady(A); await fontsReady(D); await wait(800)
  // The only addition the owner asked for since: a small Privacy link at the bottom. It's checked, then set aside for the comparison.
  check('a small Privacy link at the bottom goes to /privacy.html', (await A.ev(`(()=>{const a=[...document.querySelectorAll('footer a')].find(a=>a.innerText.trim()==='Privacy');return a?a.getAttribute('href'):null})()`)) === '/privacy.html')
  await A.ev(`document.querySelector('footer a[href="/privacy.html"]').remove()`)
  check('no [kcal] or [X g] placeholders are left', !/\[(kcal|X g)\]/.test(await A.text()))
  // The approved file, with the placeholders swapped for the sample numbers the owner asked for, in order.
  const numbers = ['1,850 kcal', '150 kcal', '45 g', '640 kcal', '38 g', '420 kcal']
  await D.ev(`(()=>{const n=${JSON.stringify(numbers)};let i=0;const w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);let t;while((t=w.nextNode()))t.nodeValue=t.nodeValue.replace(/\\[(kcal|X g)\\]/g,()=>n[i++])})()`)
  check('every other word is the same as the approved design', (await A.text()) === (await D.text()), [(await A.text()).length, (await D.text()).length])
  const H = await A.ev('document.documentElement.scrollHeight')
  check('the page is the same height as the approved design', H === (await D.ev('document.documentElement.scrollHeight')), [H, await D.ev('document.documentElement.scrollHeight')])
  let same = true, differs = []
  for (let y = 0; y < H; y += 900) {
    await A.ev(`window.scrollTo(0, ${y})`); await D.ev(`window.scrollTo(0, ${y})`); await wait(250)
    if ((await shot(A)) !== (await shot(D))) { same = false; differs.push(y) }
  }
  check('on a computer, it looks pixel for pixel like the approved design (with the sample numbers)', same, differs)
  await A.ev('window.scrollTo(0, 0)')
  await A.shot('30-landing-desktop')

  // ---------- Share previews ----------
  const meta = await A.ev(`Object.fromEntries([...document.querySelectorAll('meta[name],meta[property]')].map(m=>[m.getAttribute('name')||m.getAttribute('property'),m.content]))`)
  check('it has a description for search engines', (meta.description ?? '').length > 60, meta.description)
  check('it has share-preview tags: title, description and picture', meta['og:title']?.includes('Just a conversation') && meta['og:description']?.length > 40 && meta['og:image'] === 'https://ai-food-log.pages.dev/og-image.png' && meta['twitter:card'] === 'summary_large_image', meta)
  const img = await A.ev(`new Promise(r=>{const i=new Image();i.onload=()=>r([i.naturalWidth,i.naturalHeight]);i.onerror=()=>r(null);i.src='/og-image.png'})`)
  check('the preview picture is there, 1200 by 630', img?.[0] === 1200 && img?.[1] === 630, img)

  // ---------- The privacy page ----------
  await go(A, `${ROOT}/privacy.html`, 1500)
  const privacy = await A.text()
  check('the privacy page is there, with its title and date', (await A.ev('document.title')) === 'Food Log Privacy Policy' && privacy.includes('Last updated: December 24, 2026') && privacy.includes('kaufmansystems@gmail.com'), privacy.slice(0, 200))
  check('it says who it is for and who runs it', privacy.includes('for a family and the people they invite') && privacy.includes('can see the information stored'))
  check('it still explains Health Connect, which the phone app links to', /Health Connect \(Android app\)/.test(privacy) && /stay on your phone/.test(privacy))
  check('no sideways scrolling on the privacy page', await A.ev('document.documentElement.scrollWidth <= innerWidth'))
  await A.shot('31-privacy-desktop')
  await go(A, `${ROOT}/landing.html`, 2500)

  // ---------- Phone screens ----------
  for (const width of [360, 390, 414]) {
    await A.send('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: true }); await wait(600)
    const sw = await A.ev('document.documentElement.scrollWidth')
    check(`fits a ${width} px phone with no sideways scrolling`, sw <= width, sw)
    const outside = await A.ev(`[...document.querySelectorAll('section *')].filter(e=>{const r=e.getBoundingClientRect();return r.width&&(r.left<-1||r.right>${width}+1)}).length`)
    check(`nothing sticks out past the screen edge at ${width} px`, outside === 0, outside)
    const box = await A.ev(`(()=>{const r=[...document.querySelectorAll('section span')].find(s=>s.innerText.startsWith('Plan a big dinner')).parentElement.getBoundingClientRect();return [Math.round(r.left), Math.round(r.right)]})()`)
    check(`the big message box sits inside the screen at ${width} px`, box[0] >= 16 && box[1] <= width - 16, box)
    const menu = await A.ev(`(()=>{const h=document.querySelector('header');const vis=[...h.querySelectorAll('nav a')].filter(a=>a.offsetParent).map(a=>a.innerText.trim());const r=[...h.children].map(c=>c.getBoundingClientRect());const mid=r.map(x=>x.top+x.height/2);return {vis,oneRow:Math.abs(mid[0]-mid[1])<4&&r[0].right<=r[1].left,height:Math.round(h.getBoundingClientRect().height)}})()`)
    check(`the top menu is one row with just Sign in at ${width} px`, menu.oneRow && menu.vis.length === 1 && menu.vis[0] === 'Sign in', menu)
    check(`no dotted lines in the "One chat" section at ${width} px`, await A.ev(`[...document.querySelectorAll('.wire')].every(w=>getComputedStyle(w).display==='none')`))
    const cols = await A.ev(`(()=>{const c=[...document.querySelectorAll('.fixes .convo')].map(e=>Math.round(e.getBoundingClientRect().left));return new Set(c).size})()`)
    check(`the four "Wrong guess?" cards are one per row at ${width} px`, cols === 1, cols)
  }
  await A.send('Emulation.setDeviceMetricsOverride', { width: 700, height: 900, deviceScaleFactor: 1, mobile: false }); await wait(400)
  check('above phone width the menu links are back', (await A.ev(`[...document.querySelectorAll('nav a')].filter(a=>a.offsetParent).length`)) === 4)
  await A.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true }); await wait(400)
  await A.ev('window.scrollTo(0, 0)'); await A.shot('31-landing-phone')
  await A.ev(`document.getElementById('ask').scrollIntoView()`); await wait(200); await A.shot('32-landing-phone-ask')
  await A.ev(`document.querySelector('.fixes').scrollIntoView()`); await wait(200); await A.shot('32b-landing-phone-fixes')
  await A.ev(`document.getElementById('hub').scrollIntoView()`); await wait(200); await A.shot('32c-landing-phone-hub')
  await A.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false }); await wait(400)

  // ---------- The buttons ----------
  const links = await A.ev(`[...document.querySelectorAll('a')].filter(a=>/Sign in|Continue with Google|Get it for Android/.test(a.innerText)).map(a=>[a.innerText.trim(), a.getAttribute('href')])`)
  check('"Sign in" and both "Continue with Google" open the sign-in inside the site', links.filter(([t]) => /Sign in|Continue with Google/.test(t)).length === 3 && links.filter(([t]) => /Sign in|Continue with Google/.test(t)).every(([, h]) => h === '/?signin'), links)
  check('both "Get it for Android" use the same app file link as the app\'s own updates', links.filter(([t]) => /Android/.test(t)).length === 2 && links.filter(([t]) => /Android/.test(t)).every(([, h]) => /\/app\/food-log\.apk$/.test(h)), links)
  check('the menu links still jump down the page', (await A.ev(`[...document.querySelectorAll('nav a')].slice(0,3).map(a=>a.getAttribute('href')).join()`)) === '#hub,#ask,#family')
  // The big message box, its arrow and the suggestion chips at the top open sign-in.
  const hero = await A.ev(`(()=>{const h=document.querySelector('h1').closest('section');const box=[...h.querySelectorAll('a')].find(a=>a.innerText.includes('Plan a big dinner'));const chips=[...h.querySelectorAll('a.chip')];return {box:box?.getAttribute('href'),arrow:!!box?.querySelector('.go'),chips:chips.map(c=>c.getAttribute('href')),n:chips.length,cursor:getComputedStyle(chips[0]).cursor}})()`)
  check('the message box (with its arrow) and all six chips at the top open sign-in', hero.box === '/?signin' && hero.arrow && hero.n === 6 && hero.chips.every((h) => h === '/?signin') && hero.cursor === 'pointer', hero)

  // The Chat | Classic switch flips.
  const mode = () => A.ev(`[...document.querySelectorAll('.mode button')].map(b=>b.innerText.trim()+':'+b.getAttribute('aria-pressed')+':'+getComputedStyle(b).backgroundColor).join('|')`)
  const before = await mode()
  await A.ev(`document.querySelector('.mode button').click()`); await wait(300)
  const after = await mode()
  check('the Chat | Classic switch starts on Classic and flips to Chat when tapped', /Classic:true/.test(before) && /Chat:true/.test(after) && /Classic:false/.test(after) && before !== after, [before, after])
  await A.ev(`[...document.querySelectorAll('.mode button')][1].click()`); await wait(300)
  check('and back to Classic', (await mode()) === before)

  // ---------- Send my idea, as a visitor ----------
  await A.ev(`document.getElementById('idea').scrollIntoView({block:'center'})`)
  await A.ev(`document.querySelector('[data-action="send-idea"]').click()`); await wait(500)
  check('an empty idea is not sent', ideas().length === 0)
  check('it says "Type your idea first."', (await A.ev(`document.querySelector('[data-action="idea-note"]').innerText`)) === 'Type your idea first.')
  await A.shot('34-landing-empty-idea')
  await A.box('#idea', 'Track water too'); await A.ev(`document.querySelector('[data-action="send-idea"]').click()`); await wait(1200)
  check('"Send my idea" saves it, and says thank you', ideas().length === 1 && ideas()[0].text === 'Track water too' && (await A.text()).includes('Thank you! Sent.'), [ideas(), (await A.text()).match(/Thank[^\n]*/)?.[0]])
  check("a visitor's idea has no name on it", ideas()[0].profile_name === null)
  check('and the box is emptied', (await A.ev(`document.getElementById('idea').value`)) === '')
  check('the "Type your idea first." note is gone once an idea is sent', (await A.ev(`document.querySelector('[data-action="idea-note"]').innerText`)) === '')

  // Tapping a suggestion chip opens sign-in, right here on the landing page (the owner asked, Dec 2026).
  const dialogOpen = () => A.ev(`!!document.querySelector('dialog.signin')?.open`)
  await A.ev(`document.querySelector('a.chip').click()`); await wait(1500)
  check('tapping a chip at the top opens sign-in on the landing page itself', (await A.ev('location.pathname')) === '/landing.html' && (await dialogOpen()), await A.ev('location.href'))
  check('the sign-in window has its title, Google\'s button and the note about old profiles', /Sign in to Fuel Log/.test(await A.text()) && (await A.text()).includes('enter your old PIN once') && (await A.ev(`!!document.querySelector('.signin-google iframe, .signin-google div[role=button]')`)), (await A.text()).slice(0, 300))
  await A.shot('35-landing-signin-desktop')
  await A.ev(`document.querySelector('.signin-close').click()`); await wait(300)
  check('the × closes it', !(await dialogOpen()))
  for (const label of ['Sign in', 'Continue with Google']) {
    await A.ev(`[...document.querySelectorAll('a')].find(a=>a.innerText.trim()===${JSON.stringify(label)}).click()`); await wait(600)
    check(`"${label}" opens the same sign-in window`, (await A.ev('location.pathname')) === '/landing.html' && (await dialogOpen()))
    await A.ev(`document.querySelector('dialog.signin').close()`); await wait(200)
  }
  // An old ?signin link, and the app sending someone to sign in, land here with the window open.
  await go(A, `${ROOT}/?signin`, 2500)
  check('an old ?signin link opens the landing page with sign-in open', (await A.ev('location.pathname')) === '/landing.html' && (await dialogOpen()), await A.ev('location.href'))
  await A.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true }); await wait(500)
  const fits = await A.ev(`(()=>{const r=document.querySelector('dialog.signin').getBoundingClientRect();return [Math.round(r.left),Math.round(r.right)]})()`)
  check('on a phone the sign-in window fits the screen', fits[0] >= 12 && fits[1] <= 390 - 12, fits)
  await A.shot('36-landing-signin-phone')
  await A.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false }); await wait(400)

  // ---------- Signing in from the landing page ----------
  await googleSignIn(A, { sub: 'g-alex', email: 'alex@example.com', name: 'Alex Miller' }); await wait(1000)
  check('signing in there opens the app, to move the old profile', (await A.ev('location.pathname')) === '/' && (await A.text()).includes('Move your profile.'), (await A.text()).slice(0, 200))
  // A computer that was never in the old family: the old family code first, then Alex's old profile and PIN.
  await A.fill('Old family code', OLD.code); await A.click('Show the old profiles'); await wait(800)
  await A.click('Alex', false); await wait(300)
  await A.fill('Old PIN', OLD.alex.pin); await A.click('Move my profile'); await wait(3500)
  await go(A, `${ROOT}/`, 3000)
  check('someone signed in goes straight to the app, as before', (await A.ev('location.pathname')) === '/' && (await A.text()).includes('Eaten today'), (await A.text()).slice(0, 200))
  await go(A, `${ROOT}/landing.html`, 2500)
  await A.ev(`[...document.querySelectorAll('a')].find(a=>a.innerText.trim()==='Sign in').click()`); await wait(1500)
  check('someone signed in who taps Sign in goes straight to the app', (await A.ev('location.pathname')) === '/', await A.ev('location.href'))
  await go(A, `${ROOT}/landing.html`, 2500)
  await A.box('#idea', 'A dark mode please'); await A.ev(`document.querySelector('[data-action="send-idea"]').click()`); await wait(1200)
  check("an idea from someone signed in notes who sent it", ideas().at(-1)?.text === 'A dark mode please' && ideas().at(-1)?.profile_name === 'Alex Miller', ideas())

  // ---------- The Ideas list in Settings: Alex (owner of the family from before Google sign-in) only ----------
  await go(A, `${ROOT}/`, 3000)
  await A.page('Family', 1500)
  const code = await A.ev(`document.querySelector('[aria-label="Join code"]')?.innerText`)
  await A.page('Ideas', 1500)
  let t = await A.text()
  check('Alex sees an Ideas list in Settings, newest first, with who sent each', t.includes('Ideas') && t.indexOf('A dark mode please') > -1 && t.indexOf('A dark mode please') < t.indexOf('Track water too') && t.includes('A visitor'), t.slice(t.indexOf('Ideas') - 20, t.indexOf('Ideas') + 300))
  await A.ev(`document.querySelector('[aria-label="Ideas"]')?.scrollIntoView({block:'center'})`); await wait(200); await A.shot('33-settings-ideas')
  // Someone new joins Alex's family with the join code: not the owner, so no Ideas.
  const B = await device('B')
  await go(B, `${ROOT}/?signin`)
  await googleSignIn(B, { sub: 'g-new', email: 'new@example.com', name: 'New person' })
  await B.click("I'm new here"); await wait(300); await B.click('Join a family with a code'); await B.fill('Join code', code); await B.click('Join'); await wait(3000)
  await B.page('Family', 1500)
  t = await B.text()
  await B.click('Settings'); await wait(500)
  check('and has no Ideas in Settings', !(await B.ev(`!!document.querySelector('button[aria-label="Ideas"]')`)))
  check('nobody else in the family sees the Ideas list', t.includes('New person') && !t.includes('Track water too') && !(await B.ev(`!!document.querySelector('[aria-label="Ideas"]')`)), t.slice(0, 300))
  const r = await B.ev(`fetch('http://127.0.0.1:8799/ideas',{headers:{'X-Device-Token':${JSON.stringify((await B.device()).token)}}}).then(r=>r.status)`)
  check('and the Worker refuses them too', r === 403, r)
  // Someone who starts a family of their own isn't the main account either.
  const E = await device('E')
  await go(E, `${ROOT}/?signin`)
  await googleSignIn(E, 'eve')
  await E.click("I'm new here"); await wait(300); await E.click('Start a new family'); await wait(200); await E.fill('Family name', 'Eves'); await E.click('Start family'); await wait(2000)
  const r2 = await E.ev(`fetch('http://127.0.0.1:8799/ideas',{headers:{'X-Device-Token':${JSON.stringify((await E.device()).token)}}}).then(r=>r.status)`)
  check("the owner of a different family can't read the ideas", r2 === 403, r2)

  // With new families closed, as on the real Worker, there is no button to start one.
  const F = await device('F')
  await F.send('Page.addScriptToEvaluateOnNewDocument', { source: `const real = window.fetch.bind(window); window.fetch = async (u, o) => { const r = await real(u, o); if (!String(u?.url ?? u).endsWith('/auth/config')) return r; return Response.json({ ...(await r.json()), newFamilies: false }) }` })
  await go(F, `${ROOT}/?signin`, 3000)
  await googleSignIn(F, { sub: 'g-finn', email: 'finn@example.com', name: 'Finn' }); await wait(1000)
  await F.click("I'm new here"); await wait(500)
  const closed = await F.text()
  check('with new families closed, someone new can only join', closed.includes('Join a family with a code') && !closed.includes('Start a new family') && /health coach's code/.test(closed), closed.slice(0, 500))
  // Flooding is limited.
  let last = 200
  for (let i = 0; i < 12; i++) last = await B.ev(`fetch('http://127.0.0.1:8799/ideas',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text:'spam ${'$'}{Date.now()}'})}).then(r=>r.status)`)
  check('too many ideas from one place in an hour are turned away', last === 429, last)
} catch (e) { fail++; console.log('STOPPED', e.message.slice(0, 500)) }
const real = [...new Set(problems)].filter((p) => !/fonts\.g|net::/.test(p))
console.log('problems:', JSON.stringify(real.slice(0, 6)))
if (real.length) { fail++; console.log('FAIL  no errors in the page') }
console.log(`RESULT ${pass} passed, ${fail} failed`)
stopChrome(); w.stop()
process.exit(fail ? 1 : 0)
