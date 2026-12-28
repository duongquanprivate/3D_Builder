/**
 * Waits for the next animation frames, but never longer than `limitMs` in total. A browser tab in the background
 * does not run animation frames at all, so a plain requestAnimationFrame wait would hang a screenshot forever.
 */
export function nextFrames(n = 2, limitMs = 250): Promise<void> {
  return new Promise<void>((done) => {
    let finished = false
    const fin = () => { if (!finished) { finished = true; done() } }
    const step = (k: number) => { if (k <= 0) fin(); else requestAnimationFrame(() => step(k - 1)) }
    setTimeout(fin, limitMs)
    step(n)
  })
}
