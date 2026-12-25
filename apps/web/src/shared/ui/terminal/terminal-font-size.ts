import { useStoredChoice } from '@/shared/ui/console-player/console-preferences'

export const terminalFontSizes = { min: 10, max: 20, initial: 14 } as const

/** Small enough that a terminal keeps most of its columns in the mini-player. */
export const miniTerminalFontSize = 8

export const clampTerminalFontSize = (size: number) =>
  Math.min(terminalFontSizes.max, Math.max(terminalFontSizes.min, size))

const sizes = Array.from({ length: terminalFontSizes.max - terminalFontSizes.min + 1 }, (_, index) =>
  String(terminalFontSizes.min + index)
)

/** The text size of the terminals in the console player. It belongs to the browser. */
export const useTerminalFontSize = () => {
  const [size, choose] = useStoredChoice(
    'rebroid.console-player.terminal-font-size',
    sizes,
    String(terminalFontSizes.initial)
  )
  return [Number(size), (next: number) => choose(String(clampTerminalFontSize(next)))] as const
}
