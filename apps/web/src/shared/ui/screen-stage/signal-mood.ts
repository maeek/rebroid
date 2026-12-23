/**
 * What a machine's screen shows while there is no live picture:
 *
 * - `asleep`: the machine is off. Dark, and hardly moving.
 * - `tuning`: a picture is on its way. The liveliest one.
 * - `adrift`: nothing is on its way and nothing is wrong, such as a console the person closed.
 * - `lost`: the picture could not be had.
 * - `live`: the picture is there, and the glyphs give way to it.
 */
export type SignalMood = 'asleep' | 'tuning' | 'adrift' | 'lost' | 'live'

export type SignalLevels = {
  /** How many of the glyphs are lit. */
  glyphs: number
  /** How fast the pattern flows through the glyphs and the held picture sways. */
  flow: number
  /** How far rows slip sideways. */
  tear: number
  /** How many of the glyphs took the danger tone. */
  alarm: number
  /** The way from the held picture as it was to a soft wash of its colors. */
  blur: number
  /** How far the held picture loses its color and sinks into the dark, so text over it reads. */
  dim: number
}

/** A field that has just appeared: the held picture exactly as it was, or a dark screen. Every mood grows out of it. */
export const signalStart: SignalLevels = { glyphs: 0, flow: 0.3, tear: 0, alarm: 0, blur: 0, dim: 0 }

export const signalLevels: Record<SignalMood, SignalLevels> = {
  asleep: { glyphs: 0.6, flow: 0.4, tear: 0, alarm: 0, blur: 1, dim: 1 },
  tuning: { glyphs: 1, flow: 1.5, tear: 0, alarm: 0, blur: 0.6, dim: 0.8 },
  adrift: { glyphs: 0.8, flow: 0.7, tear: 0, alarm: 0, blur: 0.8, dim: 0.88 },
  lost: { glyphs: 1, flow: 0.7, tear: 1, alarm: 1, blur: 0.8, dim: 0.88 },
  live: { glyphs: 0, flow: 1.5, tear: 0, alarm: 0, blur: 0, dim: 0 }
}

/** Moves a level towards its target by the time that passed, so a slow frame lands where fast ones would. */
export const easeLevel = (value: number, target: number, seconds: number, settleSeconds: number) =>
  target + (value - target) * Math.exp(-seconds / settleSeconds)
