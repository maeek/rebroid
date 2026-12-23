/**
 * What a machine's screen shows while there is no live picture:
 *
 * - `asleep`: the machine is off. Still and dark.
 * - `tuning`: a picture is on its way. The only mood that keeps moving for as long as it lasts.
 * - `adrift`: nothing is on its way and nothing is wrong, such as a console the person closed.
 * - `lost`: the picture could not be had.
 * - `live`: the picture is there, and the glass clears.
 */
export type SignalMood = 'asleep' | 'tuning' | 'adrift' | 'lost' | 'live'

export type SignalLevels = {
  /** How bright the light behind the glass is. */
  light: number
  /** How fast the light and the held picture move behind the glass. */
  flow: number
  /** How strongly the ribs of the glass bend what is behind them. */
  glass: number
  /** How far the ribs slip out of line. */
  slip: number
  /** The way from the accent to the danger tone. */
  alarm: number
  /** The way from the held picture as it was to a soft wash of its colors. */
  blur: number
  /** How far the held picture loses its color and sinks into the dark, so text over it reads. */
  dim: number
}

/** A field that has just appeared: the held picture exactly as it was, or a dark screen. Every mood grows out of it. */
export const signalStart: SignalLevels = { light: 0, flow: 0.3, glass: 0, slip: 0, alarm: 0, blur: 0, dim: 0 }

export const signalLevels: Record<SignalMood, SignalLevels> = {
  asleep: { light: 0.22, flow: 0, glass: 1, slip: 0, alarm: 0, blur: 1, dim: 1 },
  tuning: { light: 0.9, flow: 0.8, glass: 1, slip: 0, alarm: 0, blur: 0.6, dim: 0.76 },
  adrift: { light: 0.45, flow: 0.2, glass: 1, slip: 0, alarm: 0, blur: 0.8, dim: 0.86 },
  lost: { light: 0.75, flow: 0.12, glass: 1, slip: 1, alarm: 1, blur: 0.8, dim: 0.86 },
  live: { light: 0, flow: 0.8, glass: 0, slip: 0, alarm: 0, blur: 0, dim: 0 }
}

/** How long a mood keeps moving by itself. Only waiting has no end. A pointer over the stage starts the rest again. */
export const signalRestAfterMs: Record<SignalMood, number> = {
  asleep: 1_500,
  tuning: Infinity,
  adrift: 14_000,
  lost: 14_000,
  live: Infinity
}

/** Moves a level towards its target by the time that passed, so a slow frame lands where fast ones would. */
export const easeLevel = (value: number, target: number, seconds: number, settleSeconds: number) =>
  target + (value - target) * Math.exp(-seconds / settleSeconds)
