import { describe, expect, it } from 'vitest'
import { appendRecordedInput, type RecordedStep } from './recorded-steps'
import type { RecordedViewerInput } from '@rebroid/core/android/viewer-input-recording'

const play = (inputs: [RecordedViewerInput, number][], keepPauses = false) =>
  inputs.reduce<RecordedStep[]>((steps, [input, at]) => appendRecordedInput(steps, input, at, keepPauses), [])

const key = (value: string): RecordedViewerInput => ({ kind: 'key', key: value })

describe('recorded steps', () => {
  it('turns taps, long presses, swipes and device buttons into steps', () => {
    const steps = play([
      [{ kind: 'tap', point: { x: 0.05, y: 0.05 } }, 0],
      [{ kind: 'swipe', start: { x: 0.5, y: 0.5 }, end: { x: 0.5, y: 0.5 }, durationMs: 800 }, 100],
      [{ kind: 'swipe', start: { x: 0.5, y: 0.8 }, end: { x: 0.5, y: 0.2 }, durationMs: 240 }, 200],
      [{ kind: 'command', command: 'home' }, 300]
    ])
    expect(steps.map(({ uses, label, longPress, input }) => ({ uses, label, longPress, input }))).toEqual([
      { uses: 'android.tapNormalized', label: 'Tap relative position', longPress: false, input: { x: 0.05, y: 0.05 } },
      {
        uses: 'android.swipeNormalized',
        label: 'Swipe',
        longPress: true,
        input: { start: { x: 0.5, y: 0.5 }, end: { x: 0.5, y: 0.5 }, durationMs: 800 }
      },
      {
        uses: 'android.swipeNormalized',
        label: 'Swipe',
        longPress: false,
        input: { start: { x: 0.5, y: 0.8 }, end: { x: 0.5, y: 0.2 }, durationMs: 240 }
      },
      { uses: 'android.viewerCommand', label: 'Device control', longPress: false, input: { command: 'home' } }
    ])
    expect(steps.map(item => item.summary)).toEqual([
      { kind: 'point', point: { x: 0.05, y: 0.05 } },
      { kind: 'press', point: { x: 0.5, y: 0.5 }, durationMs: 800 },
      { kind: 'swipe', start: { x: 0.5, y: 0.8 }, end: { x: 0.5, y: 0.2 } },
      { kind: 'literal', value: 'home' }
    ])
  })

  it('joins typed characters into one text step and takes back with Backspace', () => {
    const steps = play([
      [key('h'), 0],
      [key('e'), 50],
      [key('y'), 100],
      [key('Backspace'), 150],
      [key('Shift'), 160],
      [key('Enter'), 200]
    ])
    expect(steps.map(({ uses, input }) => ({ uses, input }))).toEqual([
      { uses: 'android.inputText', input: { text: 'he' } },
      { uses: 'android.key', input: { key: 'KEYCODE_ENTER' } }
    ])
  })

  it('keeps long pauses as waits only when asked', () => {
    const tap = { kind: 'tap', point: { x: 0.1, y: 0.1 } } as const
    const inputs: [RecordedViewerInput, number][] = [
      [tap, 0],
      [tap, 3_240]
    ]
    expect(play(inputs).map(item => item.uses)).toEqual(['android.tapNormalized', 'android.tapNormalized'])
    const kept = play(inputs, true)
    expect(kept.map(item => item.uses)).toEqual(['android.tapNormalized', 'android.wait', 'android.tapNormalized'])
    expect(kept[1]?.input).toEqual({ durationMs: 3200 })
    expect(kept[1]?.summary).toEqual({ kind: 'wait', durationMs: 3200 })
  })
})
