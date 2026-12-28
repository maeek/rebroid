/** What the console says while it carries out each power action. */
export const powerPhases = {
  start: 'starting',
  stop: 'stopping',
  restart: 'restarting',
  recreate: 'recreating'
} as const

/** A power action, and the dialog that asks about it. Only a start with the saved profile runs without its dialog. */
export type PowerAction = keyof typeof powerPhases
