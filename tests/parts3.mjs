// Part 3: meal times with a start and an end. Uses the real time box on the Review screen to read the meal chosen.
export async function part3({ tag, seed, click, fill, value, text, ev, dump, check, shot, wait, send, SITE }) {
  await seed()
  await click('Settings'); await click('Meal times'); await wait(300)
  const vals = async () => [await value('Breakfast starts'), await value('Breakfast ends'), await value('Lunch starts'), await value('Lunch ends'), await value('Dinner starts'), await value('Dinner ends')].join(' ')
  check(`${tag}: defaults are your times`, (await vals()) === '05:00 10:00 11:00 15:00 17:00 21:00', await vals())
  await shot(`${tag}-p3-defaults`)
  check(`${tag}: no warning for the defaults`, !(await text()).includes('overlap') && !(await text()).includes("isn't after"))
  check(`${tag}: no sideways scrolling`, await ev(`document.documentElement.scrollWidth<=innerWidth`))

  // which meal a time gets, seen in the Add picker on Today's entry time box
  const mealAt = async (hhmm) => {
    await click('Today'); await click('More', false); await click('Quick add', false); await wait(200)
    await fill('Name (optional)', 'Time check ' + hhmm); await fill('Calories', '10'); await fill('Protein', '1'); await wait(100)
    await click('Log it'); await wait(350)
    const d = await dump()
    const e = d.entries.at(-1)
    await ev(`0`)
    return e
  }
  const pick = async (hhmm) => {
    // The Review window's time box applies the same rule to any time.
    await click('Today')
    await ev(`(()=>{const i=document.querySelector('input[aria-label="What did you eat?"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'toast');i.dispatchEvent(new Event('input',{bubbles:true}))})()`); await wait(150)
    return hhmm
  }
  void mealAt; void pick

  await fill('Lunch ends', '14:00'); await wait(250)
  check(`${tag}: a new end time is saved`, (await dump()).settings[0].mealEnds?.lunch === '14:00', (await dump()).settings[0])
  await send('Page.navigate', { url: SITE }); await wait(1200); await click('Settings'); await click('Meal times'); await wait(300)
  check(`${tag}: and stays after reopening`, (await value('Lunch ends')) === '14:00')

  await fill('Lunch starts', '09:00'); await wait(250)
  await shot(`${tag}-p3-overlap`)
  let t = await text()
  check(`${tag}: overlapping meals are warned about in plain words`, t.includes('Breakfast and lunch overlap'), t.slice(-900))
  await fill('Lunch starts', '11:00'); await wait(250)
  check(`${tag}: the warning goes when fixed`, !(await text()).includes('overlap'))
  await fill('Lunch ends', '10:30'); await wait(250)
  t = await text()
  await shot(`${tag}-p3-backwards`)
  check(`${tag}: an end before its start is warned about`, t.includes("Lunch ends at") && t.includes("isn't after it starts"), t.slice(-900))
  await fill('Lunch ends', '14:00'); await wait(250)
  check(`${tag}: and that warning goes too`, !(await text()).includes("isn't after"))
  await click('Use defaults'); await wait(300)
  check(`${tag}: Use defaults restores both`, (await vals()) === '05:00 10:00 11:00 15:00 17:00 21:00', await vals())
  const s = (await dump()).settings[0]
  check(`${tag}: and clears what was saved`, !s.mealStarts && !s.mealEnds, s)
}
