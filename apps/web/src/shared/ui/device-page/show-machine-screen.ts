import { createContext } from 'react'

/** Brings the screen of a machine's page into view, for a section that sends a person there. */
export const ShowMachineScreen = createContext<() => void>(() => undefined)
