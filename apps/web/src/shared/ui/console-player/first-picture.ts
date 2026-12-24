import { findsPicture } from '@/shared/ui/screen-stage/held-picture'

/** How often a connected screen is checked for its first picture. */
const firstPictureCheckMs = 80

/** Looks for the first picture on a screen that connected, and calls back once with its canvas. Returns how to stop. */
export const watchFirstPicture = (
  currentCanvas: () => HTMLCanvasElement | null | undefined,
  onFound: (canvas: HTMLCanvasElement) => void
) => {
  let timer: number | undefined
  let stopped = false
  const sampler = document.createElement('canvas')
  const lookIn = (ms: number) => {
    timer = window.setTimeout(() => void look(), ms)
  }
  const look = async () => {
    const from = performance.now()
    const canvas = currentCanvas()
    const found = canvas ? await findsPicture(canvas, sampler) : false
    if (stopped) return
    if (canvas && found) onFound(canvas)
    // A browser that is slow to answer is asked less often.
    else lookIn(Math.max(firstPictureCheckMs, (performance.now() - from) * 4))
  }
  lookIn(firstPictureCheckMs)
  return () => {
    stopped = true
    window.clearTimeout(timer)
  }
}
