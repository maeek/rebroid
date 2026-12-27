import type { ReactNode } from 'react'

/**
 * One control of a screen. The toolbar decides where it stands: in the bar on desktop, in the page's top bar and its
 * menu on phones, and in the floating bar in fullscreen.
 */
export type ConsoleTool = {
  id: string
  label: string
  icon: ReactNode
  disabled?: boolean
  /** Whether it is on, for a control that switches something. */
  pressed?: boolean
  /** Shows the label beside the icon where the bar has room. */
  named?: boolean
  /** Stands in the top bar of a phone. The others are in its menu. */
  quick?: boolean
} & (
  | { onSelect: () => void; panel?: undefined }
  /** Opens beside the screen, or from the bottom of a phone. */
  | { panel: (close: () => void) => ReactNode; onSelect?: undefined }
)
