import { machineIconKeys } from '@rebroid/core/machines/icons'
import { describe, expect, it } from 'vitest'
import { atHome, markHome, markScene } from './mark-scene'
import { isMarkTile, markSubjectOf, markTiles } from './mark-subject'

describe('the mark of a machine', () => {
  it('is the penguin for every Linux distribution and the desktop without a known icon', () => {
    expect(markSubjectOf('ubuntu')).toBe('linux')
    expect(markSubjectOf('windows')).toBe('windows')
    expect(markSubjectOf(null)).toBe('desktop')
    expect(markSubjectOf('dropped-later')).toBe('desktop')
  })

  it('starts as the whole mark and ends with the machine alone', () => {
    for (const subject of ['docker', ...machineIconKeys.map(markSubjectOf)] as const) {
      const { glyph, cursor, ...tiles } = markScene(subject)
      expect(cursor?.at(-1)?.opacity).toBe(0)
      expect(glyph !== undefined).toBe(!isMarkTile(subject))
      for (const tile of markTiles) {
        expect(tiles[tile]?.[0].transform).toBe(atHome)
        expect(tiles[tile]?.at(-1)?.opacity).toBe(tile === subject ? undefined : 0)
      }
    }
  })

  it('keeps its moments in order, or the browser refuses the scene', () => {
    for (const subject of ['android', 'docker'] as const) {
      for (const frames of Object.values(markScene(subject))) {
        const offsets = frames.map(frame => Number(frame.offset))
        expect(offsets).toEqual(offsets.toSorted((a, b) => a - b))
        expect([offsets[0], offsets.at(-1)]).toEqual([0, 1])
      }
    }
  })

  it('goes home with the tile that filled it, while the other parts are in their place at once', () => {
    const tile = markHome('android', { transform: 'matrix(1, 0, 0, 1, 11, 11)', opacity: '1' })
    expect(tile.map(frame => frame.transform)).toEqual(['matrix(1, 0, 0, 1, 11, 11)', atHome])
    const cursor = markHome('cursor', { transform: 'matrix(0.5, 0, 0, 0.5, -6, -6)', opacity: '0' })
    expect(cursor.every(frame => frame.transform === atHome)).toBe(true)
    expect(cursor.at(-1)?.opacity).toBe(1)
  })
})
