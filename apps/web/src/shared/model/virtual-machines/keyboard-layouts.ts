import type { VirtualMachineKeyboardLayout } from '@/shared/contracts/virtual-machines'

/** The keyboard layouts a virtual machine's console can use, as the orchestrator accepts them. */
export const keyboardLayouts = [
  'us',
  'gb',
  'de',
  'fr',
  'es',
  'it',
  'pl',
  'se',
  'ch-de'
] as const satisfies readonly VirtualMachineKeyboardLayout[]

// Fails to compile when the orchestrator accepts a layout this list lacks.
type MissingLayouts = Exclude<VirtualMachineKeyboardLayout, (typeof keyboardLayouts)[number]>
const everyLayoutListed: [MissingLayouts] extends [never] ? true : never = true
void everyLayoutListed
