/** The server reads the height from here, so a page that loads already has it. */
export const consoleHeightCookie = 'rebroid-console-height'

export const minConsoleHeight = 240
export const defaultConsoleHeight = 480

/** The viewport height the player leaves for the page header. */
const headerAllowance = 56

/** The tallest the player gets: the viewport height less the page header. */
export const maxConsoleHeight = (viewportHeight: number) =>
  Math.max(minConsoleHeight, Math.floor(viewportHeight - headerAllowance))

export const clampConsoleHeight = (height: number, max: number) =>
  Math.min(Math.max(Math.round(height), minConsoleHeight), Math.max(max, minConsoleHeight))

/** The same limits in CSS, for a server that does not know the viewport. */
export const consoleHeightStyle = (height: number) => ({
  height: `clamp(${minConsoleHeight}px, ${Math.round(height)}px, 100dvh - ${headerAllowance}px)`
})

/** A height as a cookie or the browser's storage kept it, or null when it is not one. */
export const parseConsoleHeight = (value: string | null | undefined) => {
  const height = Number(value)
  return Number.isFinite(height) && height > 0 ? Math.round(height) : null
}
