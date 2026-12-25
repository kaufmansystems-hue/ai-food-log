import { useRef, useState } from 'react'
import { NOTHING_FOUND, explainProblem, type Problem } from '../services/problems.ts'
import { photoReviewItems, refineItem, streamReviewItems, type ReviewItem } from '../services/review.ts'

/**
 * Runs the "Does this look right?" check for typed text. Each food appears as soon as the AI has it,
 * then known foods replace the guesses in the background, unless the item was already changed by hand.
 */
export function useReview(onFailed: (text: string, problem: Problem, photo?: Blob) => void) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  /** null while the AI is still answering */
  const [items, setItems] = useState<ReviewItem[] | null>(null)
  /** More foods are still on their way, so the list can't be logged yet. */
  const [reading, setReading] = useState(false)
  /** The AI stopped partway, so foods may be missing. */
  const [cutShort, setCutShort] = useState(false)
  const run = useRef(0)
  /** The meal photo being checked, shown small at the top so the foods can be compared with it. */
  const [photoUrl, setPhotoUrl] = useState<string | null>(null)

  const close = () => {
    run.current++
    setOpen(false)
    setItems(null)
    setReading(false)
    setPhotoUrl((url) => {
      if (url) URL.revokeObjectURL(url)
      return null
    })
  }

  /** A meal photo goes through the same check as typed food. */
  const startPhoto = async (photo: Blob) => {
    const id = ++run.current
    setText('')
    setItems(null)
    setCutShort(false)
    setReading(true)
    setPhotoUrl(URL.createObjectURL(photo))
    setOpen(true)
    let found: ReviewItem[] = []
    let problem: Problem | null = null
    try {
      found = await photoReviewItems(photo)
    } catch (e) {
      problem = explainProblem(e)
    }
    if (id !== run.current) return
    setReading(false)
    if (!found.length) {
      close()
      onFailed('', problem ?? NOTHING_FOUND, photo)
      return
    }
    setItems(found)
    for (const item of found)
      void refineItem(item).then((better) => {
        if (id !== run.current) return
        setItems((now) => now && now.map((i) => (i.key === better.key && !i.edited ? better : i)))
      })
  }

  const start = async (typed: string) => {
    const id = ++run.current
    setText(typed)
    setItems(null)
    setCutShort(false)
    setReading(true)
    setOpen(true)
    let count = 0
    let problem: Problem | null = null
    await streamReviewItems(typed, (item) => {
      if (id !== run.current) return
      count++
      setItems((now) => [...(now ?? []), item])
      void refineItem(item, typed).then((better) => {
        if (id !== run.current) return
        setItems((now) => now && now.map((i) => (i.key === better.key && !i.edited ? better : i)))
      })
    }).catch((e: unknown) => {
      problem = explainProblem(e)
    })
    if (id !== run.current) return
    setReading(false)
    if (!count) {
      close()
      onFailed(typed, problem ?? NOTHING_FOUND)
    } else if (problem) setCutShort(true)
  }

  return { open, text, items, reading, cutShort, photoUrl, setItems, start, startPhoto, close }
}
