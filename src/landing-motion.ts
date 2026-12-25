/*
 * The landing page's motion (landing.html), added Dec 2026 with the "Slate" colors:
 * the headline rises in word by word, the message box types out requests, sections slide in as you scroll,
 * the dashed lines flow into the chat, progress bars fill, and the Chat | Classic pill slides.
 * All the styles live in landing.html under html.moving. Nothing moves in test copies (so the page can be
 * compared with the saved design), or for people whose phone or computer is set to reduce motion.
 */
export function startMotion(): void {
  if (import.meta.env.MODE === 'test') return
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const html = document.documentElement
  html.classList.add('moving')

  // Headline: one span per word, so they rise in order.
  let i = 0
  const wrap = (node: Node) => {
    for (const n of [...node.childNodes]) {
      if (n.nodeType === Node.TEXT_NODE) {
        const frag = document.createDocumentFragment()
        for (const part of (n.textContent ?? '').split(/(\s+)/)) {
          if (!part) continue
          if (/^\s+$/.test(part)) { frag.append(part); continue }
          const s = document.createElement('span')
          s.className = 'w'
          s.style.setProperty('--i', String(i++))
          s.textContent = part
          frag.append(s)
        }
        n.replaceWith(frag)
      } else if (n instanceof HTMLElement && n.tagName !== 'BR') wrap(n)
    }
  }
  const h1 = document.querySelector('.hero h1')
  if (h1) wrap(h1)

  // The rest of the top section fades up after the headline.
  const hero = document.querySelector('.hero > div')
  let d = i * 70 + 350
  for (const el of [...(hero?.children ?? [])].slice(1) as HTMLElement[]) {
    if (el.querySelector('.chip')) {
      ;[...el.children].forEach((c, k) => { c.classList.add('up'); (c as HTMLElement).style.setProperty('--d', `${d + k * 60}ms`) })
      d += el.children.length * 60 + 80
    } else { el.classList.add('up'); el.style.setProperty('--d', `${d}ms`); d += 160 }
  }

  // Things that slide in when scrolled to.
  const mark = (els: Element[], step: number, side?: string) =>
    els.forEach((el, k) => { el.classList.add('rv'); if (side) el.classList.add(side); (el as HTMLElement).style.setProperty('--d', `${k * step}ms`) })
  document.querySelectorAll('section h2, section h2 + p, #hub .hubc, #ideas > div, #get > *').forEach((el) => el.classList.add('rv'))
  const cols = document.querySelectorAll('#hub [style*="flex: 1 1 320px"]')
  if (cols[0]) mark([...cols[0].children], 90, 'from-left')
  if (cols[1]) mark([...cols[1].children], 90, 'from-right')
  mark([...document.querySelectorAll('.fixes .convo')], 220)
  mark([...document.querySelectorAll('#ask .convo')], 110)
  mark([...document.querySelectorAll('#family > div')], 120)
  const rv = [...document.querySelectorAll('.rv')]
  if (!('IntersectionObserver' in window)) rv.forEach((el) => el.classList.add('on'))
  else {
    const seen = new IntersectionObserver((es) => {
      for (const e of es) if (e.isIntersecting) { e.target.classList.add('on'); seen.unobserve(e.target) }
    }, { threshold: 0.15, rootMargin: '0px 0px -40px 0px' })
    rv.forEach((el) => seen.observe(el))
  }

  // The message box types out different requests.
  const typed = document.getElementById('typed')
  const lines = ['Plan a big dinner Sunday and keep my protein up', 'How much granola can I have?', 'That’s coleslaw, not salad', 'Start my 36-hour fast', 'How did I do this week?']
  if (typed) {
    let li = 0, ci = 0, del = false
    typed.textContent = ''
    const tick = (): void => {
      const t = lines[li]
      if (!del) {
        typed.textContent = t.slice(0, ++ci)
        if (ci >= t.length) { del = true; window.setTimeout(tick, 2200); return }
        window.setTimeout(tick, ci === 1 ? 900 : 38 + Math.random() * 40)
        return
      }
      typed.textContent = t.slice(0, --ci)
      if (ci <= 0) { del = false; li = (li + 1) % lines.length; window.setTimeout(tick, 350); return }
      window.setTimeout(tick, 18)
    }
    tick()
  }

  // Chat | Classic: a pill slides to the one that's on. (landing.ts flips which one is on.)
  const mode = document.querySelector<HTMLElement>('.mode')
  if (mode) {
    const pill = document.createElement('span')
    pill.className = 'pill'
    mode.prepend(pill)
    const place = () => {
      const on = mode.querySelector<HTMLElement>('[aria-pressed="true"]')
      if (on) { pill.style.left = `${on.offsetLeft}px`; pill.style.width = `${on.offsetWidth}px` }
    }
    new MutationObserver(place).observe(mode, { attributes: true, subtree: true, attributeFilter: ['aria-pressed'] })
    window.addEventListener('resize', place)
    void document.fonts?.ready.then(place)
    place()
  }
}
