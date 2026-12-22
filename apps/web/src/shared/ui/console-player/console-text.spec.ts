import { expect, it } from 'vitest'
import { consoleTextChords } from './console-text'

const codes = (...args: Parameters<typeof consoleTextChords>) =>
  consoleTextChords(...args).chords.map(chord => chord.map(key => key.code).join('+'))

it('holds Shift for the characters that need it', () => {
  expect(codes('Pass!', 'us')).toEqual(['ShiftLeft+KeyP', 'KeyA', 'KeyS', 'KeyS', 'ShiftLeft+Digit1'])
  expect(consoleTextChords('P', 'us').chords[0]?.at(-1)?.keysym).toBe('P'.charCodeAt(0))
})

it('uses the keys of the layout, with AltGr and dead keys', () => {
  expect(codes('z', 'de')).toEqual(['KeyY'])
  expect(codes('ł', 'pl')).toEqual(['AltRight+KeyL'])
  const dead = consoleTextChords('ê', 'de').chords
  expect(dead).toHaveLength(2)
  expect(dead[0]?.at(-1)?.keysym).toBe(0)
  expect(dead[1]?.at(-1)?.keysym).toBe(0xea)
})

it('sends Enter and Tab as keys', () => {
  expect(consoleTextChords('\n\t', 'us').chords.flat()).toEqual([
    { keysym: 0xff0d, code: 'Enter' },
    { keysym: 0xff09, code: 'Tab' }
  ])
})

it('leaves out what the layout cannot type, and says so', () => {
  expect(consoleTextChords('a€b漢', 'us')).toMatchObject({ untyped: '€漢' })
  expect(codes('a€b漢', 'us')).toEqual(['KeyA', 'KeyB'])
})
