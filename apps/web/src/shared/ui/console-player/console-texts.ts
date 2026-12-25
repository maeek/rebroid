import { createContext, useContext } from 'react'
import type { ConsoleClosure } from './console-session'

/**
 * The player's texts that speak of a virtual machine and its guest. A caller that shows another computer gives
 * its own through the context, and what it leaves out stays as it is.
 */
export type ConsoleTexts = {
  /** The name of the player's region. */
  label: string
  connecting: string
  reconnecting: string
  failed: string
  disconnected: string
  closed: (closure: ConsoleClosure) => string
  resizeGuest: string
  resizeGuestDescription: string
  /** The button of Remote Desktop that sends the clipboard. */
  sendClipboard: string
  clipboardSendLabel: string
  clipboardSend: string
  clipboardReceivedLabel: string
}

export const ConsoleTextsContext = createContext<Partial<ConsoleTexts>>({})

export const useConsoleTexts = () => useContext(ConsoleTextsContext)
