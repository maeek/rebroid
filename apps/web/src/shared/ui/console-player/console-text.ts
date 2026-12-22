import { planText } from '@rebroid/rfb/keyboard'
import { altGrKey, shiftKey, type ConsoleChord } from './console-keys'
import type { VirtualMachineKeyboardLayout } from '@/shared/contracts/virtual-machines'

const controlKeysyms: Record<string, number> = { '\n': 0xff0d, '\t': 0xff09 }

/** Latin-1 keeps its code; anything else is a Unicode keysym. */
const keysymOf = (codePoint: number) => (codePoint < 0x100 ? codePoint : 0x01000000 + codePoint)

/**
 * The key presses that type `text` on a guest with this keyboard layout, and the characters no key of it produces.
 * QEMU presses keys and derives no Shift from a character, so each press carries its own Shift and AltGr.
 */
export const consoleTextChords = (
  text: string,
  layout: VirtualMachineKeyboardLayout
): { chords: ConsoleChord[]; untyped: string } => {
  const plan = planText(text, layout)
  const chords = plan.strokes.map(({ code, shift, altGr, offset }, index): ConsoleChord => {
    const codePoint = plan.text.codePointAt(offset) ?? 0
    // The first press of a dead-key pair types nothing by itself, so it has a code and no keysym.
    const dead = plan.strokes[index + 1]?.offset === offset
    const keysym = dead ? 0 : (controlKeysyms[String.fromCodePoint(codePoint)] ?? keysymOf(codePoint))
    return [...(shift ? [shiftKey] : []), ...(altGr ? [altGrKey] : []), { keysym, code }]
  })
  return { chords, untyped: plan.unmapped.map(run => run.text).join('') }
}
