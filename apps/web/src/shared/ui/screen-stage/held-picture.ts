/** The last picture of a screen that went away, and where on the stage it was. */
export type HeldPicture = {
  image: HTMLCanvasElement
  /** As fractions of the stage, from its top left corner. */
  rect: { x: number; y: number; width: number; height: number }
}

/** Enough to start from the picture as it was: it is softened from the first moment on. */
const maxWidth = 1280

type PictureSource = HTMLCanvasElement | HTMLVideoElement

const sizeOf = (source: PictureSource) =>
  'videoWidth' in source
    ? { width: source.videoWidth, height: source.videoHeight }
    : { width: source.width, height: source.height }

/**
 * Copies what a screen shows right now. Null when there is nothing on it, or the browser does not let this page read
 * it. Call it before the screen leaves the document, while it still has its place.
 */
export const holdPicture = (source: PictureSource | null | undefined, stage: Element): HeldPicture | null => {
  if (!source) return null
  const { width, height } = sizeOf(source)
  const bounds = stage.getBoundingClientRect()
  const place = source.getBoundingClientRect()
  if (!width || !height || !bounds.width || !bounds.height || !place.width || !place.height) return null
  const scale = Math.min(1, maxWidth / width)
  const image = document.createElement('canvas')
  image.width = Math.max(1, Math.round(width * scale))
  image.height = Math.max(1, Math.round(height * scale))
  try {
    const context = image.getContext('2d')
    if (!context) return null
    context.drawImage(source, 0, 0, image.width, image.height)
    // Throws for a picture of another origin, which WebGL could not use either.
    if (!showsPicture(image)) return null
  } catch {
    return null
  }
  // A screen in a frame of its own is placed within that frame.
  const { left = 0, top = 0 } = source.ownerDocument.defaultView?.frameElement?.getBoundingClientRect() ?? {}
  return {
    image,
    rect: {
      x: (left + place.left - bounds.left) / bounds.width,
      y: (top + place.top - bounds.top) / bounds.height,
      width: place.width / bounds.width,
      height: place.height / bounds.height
    }
  }
}

/** What the frame beside a stage shows, whichever of its canvases and videos is the visible one. */
export const holdFramePicture = (frame: HTMLIFrameElement | null | undefined, stage: Element): HeldPicture | null => {
  let sources: PictureSource[] = []
  try {
    sources = [...(frame?.contentDocument?.querySelectorAll<PictureSource>('canvas, video') ?? [])]
  } catch {
    // Another origin keeps its picture to itself.
  }
  for (const source of sources) {
    const picture = holdPicture(source, stage)
    if (picture) return picture
  }
  return null
}

const sampleSize = 16
/** Above the darkest greys of a screen that is on but shows nothing yet. */
const darkest = 14

/** The rows of the samples that QEMU's one line of text falls into. */
const middleRows = [sampleSize / 2 - 1, sampleSize / 2]

type Size = { width: number; height: number }

/**
 * Whether a small copy of a screen shows anything. A machine that has just started stays black for a while, and QEMU
 * fills that time with a line of its own in the middle of a 640×480 screen: "Guest has not initialized the display
 * (yet)."
 */
const showsAnything = (copy: CanvasImageSource, screen: Size, sampler: HTMLCanvasElement) => {
  sampler.width = sampleSize
  sampler.height = sampleSize
  const context = sampler.getContext('2d', { willReadFrequently: true })
  if (!context) return true
  context.drawImage(copy, 0, 0, sampleSize, sampleSize)
  const { data } = context.getImageData(0, 0, sampleSize, sampleSize)
  const placeholderSize = screen.width === 640 && screen.height === 480
  for (let at = 0; at < data.length; at += 4) {
    const row = Math.floor(at / 4 / sampleSize)
    if (placeholderSize && middleRows.includes(row)) continue
    if (Math.max(data[at], data[at + 1], data[at + 2]) > darkest) return true
  }
  return false
}

/** Whether a screen shows anything right now. Reading it holds the page up, so ask once and not in a loop. */
export const showsPicture = (source: HTMLCanvasElement, sampler = document.createElement('canvas')) =>
  source.width > 0 && source.height > 0 && showsAnything(source, source, sampler)

/** Whether a screen shows anything yet, without holding the page up while it is copied from the graphics card. */
export const findsPicture = async (source: HTMLCanvasElement, sampler: HTMLCanvasElement) => {
  if (!source.width || !source.height) return false
  try {
    const copy = await createImageBitmap(source, {
      resizeWidth: sampleSize,
      resizeHeight: sampleSize,
      resizeQuality: 'medium'
    })
    const shows = showsAnything(copy, source, sampler)
    copy.close()
    return shows
  } catch {
    // A browser that cannot resize it on the way reads it here.
    return showsPicture(source, sampler)
  }
}
