import { workflowRunStepLabel } from '@/shared/model/workflow-action-presentation'
import type { RecordedPoint, RecordedViewerInput } from '@rebroid/core/android/viewer-input-recording'

/** What a recorded step does, for the active language to describe. */
export type RecordedSummary =
  | { kind: 'point'; point: RecordedPoint }
  | { kind: 'press'; point: RecordedPoint; durationMs: number }
  | { kind: 'swipe'; start: RecordedPoint; end: RecordedPoint }
  | { kind: 'text'; text: string }
  | { kind: 'wait'; durationMs: number }
  /** A key or device button name, shown as recorded. */
  | { kind: 'literal'; value: string }

export type RecordedStep = {
  id: string
  uses: string
  label: string
  /** A swipe that stays on one point, shown as a long press. */
  longPress: boolean
  summary: RecordedSummary
  input: Record<string, unknown>
  /** When the input that made this step arrived, in milliseconds. */
  at: number
}

/** Pauses at least this long between inputs become wait steps when pauses are kept. */
export const recordedPauseMs = 2_000
const maxRecordedPauseMs = 30_000

// Browser key names the device understands as Android key codes.
const androidKeys: Readonly<Record<string, string>> = {
  Enter: 'KEYCODE_ENTER',
  Backspace: 'KEYCODE_DEL',
  Delete: 'KEYCODE_FORWARD_DEL',
  Tab: 'KEYCODE_TAB',
  Escape: 'KEYCODE_BACK',
  ArrowUp: 'KEYCODE_DPAD_UP',
  ArrowDown: 'KEYCODE_DPAD_DOWN',
  ArrowLeft: 'KEYCODE_DPAD_LEFT',
  ArrowRight: 'KEYCODE_DPAD_RIGHT',
  PageUp: 'KEYCODE_PAGE_UP',
  PageDown: 'KEYCODE_PAGE_DOWN'
}

const samePoint = (a: RecordedPoint, b: RecordedPoint) => a.x === b.x && a.y === b.y

let nextId = 0
const step = (
  uses: string,
  input: Record<string, unknown>,
  summary: RecordedSummary,
  at: number,
  longPress = false
): RecordedStep => ({
  id: `recorded-${++nextId}`,
  uses,
  label: workflowRunStepLabel(uses),
  longPress,
  summary,
  input,
  at
})

const typed = (text: string, at: number) => step('android.inputText', { text }, { kind: 'text', text }, at)

/** The recorded input as a workflow step, or null when no step repeats it (a lone modifier key, for example). */
const stepFor = (input: RecordedViewerInput, at: number): RecordedStep | null => {
  switch (input.kind) {
    case 'tap':
      return step('android.tapNormalized', { ...input.point }, { kind: 'point', point: input.point }, at)
    case 'swipe': {
      const value = { start: input.start, end: input.end, durationMs: input.durationMs }
      if (samePoint(input.start, input.end))
        return step(
          'android.swipeNormalized',
          value,
          { kind: 'press', point: input.start, durationMs: input.durationMs },
          at,
          true
        )
      return step('android.swipeNormalized', value, { kind: 'swipe', start: input.start, end: input.end }, at)
    }
    case 'key': {
      if ([...input.key].length === 1) return typed(input.key, at)
      const key = androidKeys[input.key]
      return key ? step('android.key', { key }, { kind: 'literal', value: input.key }, at) : null
    }
    case 'command':
      return step('android.viewerCommand', { command: input.command }, { kind: 'literal', value: input.command }, at)
  }
}

/**
 * Adds one recorded input to the steps. Typed characters join the text step before them, Backspace takes back the
 * last of them, and a long enough pause becomes a wait step when pauses are kept.
 */
export const appendRecordedInput = (
  steps: RecordedStep[],
  input: RecordedViewerInput,
  at: number,
  keepPauses: boolean
): RecordedStep[] => {
  const last = steps.at(-1)
  const pause = last ? at - last.at : 0
  const paused = keepPauses && pause >= recordedPauseMs
  if (input.kind === 'key' && !paused && last?.uses === 'android.inputText') {
    const text = typeof last.input.text === 'string' ? last.input.text : ''
    if ([...input.key].length === 1) return [...steps.slice(0, -1), { ...typed(text + input.key, at), id: last.id }]
    if (input.key === 'Backspace' && text) {
      const shorter = [...text].slice(0, -1).join('')
      return shorter ? [...steps.slice(0, -1), { ...typed(shorter, at), id: last.id }] : steps.slice(0, -1)
    }
  }
  const next = stepFor(input, at)
  if (!next) return steps
  if (!paused) return [...steps, next]
  const durationMs = Math.min(maxRecordedPauseMs, Math.round(pause / 100) * 100)
  return [...steps, step('android.wait', { durationMs }, { kind: 'wait', durationMs }, at), next]
}
