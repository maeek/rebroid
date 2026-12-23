import { describe, expect, it } from 'vitest'
import { glyphStrokes, type GlyphPoint, type MeasuredPath } from './glyph-strokes'

/** A path of straight lines, measured as a browser does: moving to another stroke has no length. */
const path = (...strokes: GlyphPoint[][]): MeasuredPath => {
  const lines = strokes.flatMap(points => points.slice(1).map((to, index) => ({ from: points[index], to })))
  const lengths = lines.map(({ from, to }) => Math.hypot(to.x - from.x, to.y - from.y))
  return {
    getTotalLength: () => lengths.reduce((sum, length) => sum + length, 0),
    getPointAtLength: at => {
      let left = at
      let index = 0
      while (index < lines.length - 1 && left > lengths[index]) left -= lengths[index++]
      const { from, to } = lines[index]
      const part = Math.min(1, left / lengths[index])
      return { x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part }
    }
  }
}

describe('glyphStrokes', () => {
  it('follows a line from end to end', () => {
    const [stroke, ...others] = glyphStrokes([
      path([
        { x: 0, y: 0 },
        { x: 4, y: 0 }
      ])
    ])
    expect(others).toEqual([])
    expect(stroke.closed).toBe(false)
    expect(stroke.points[0]).toEqual({ x: 0, y: 0 })
    expect(stroke.points.at(-1)).toEqual({ x: 4, y: 0 })
  })

  it('takes a path apart where it lifts the pen', () => {
    const strokes = glyphStrokes([
      path(
        [
          { x: 0, y: 0 },
          { x: 4, y: 0 }
        ],
        [
          { x: 0, y: 9 },
          { x: 4, y: 9 }
        ]
      )
    ])
    expect(strokes.map(({ points }) => points[0].y)).toEqual([0, 9])
  })

  it('closes a stroke that ends where it began, without the point twice', () => {
    const corner = { x: 0, y: 0 }
    const [stroke] = glyphStrokes([path([corner, { x: 4, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }, corner])])
    expect(stroke.closed).toBe(true)
    expect(stroke.points.at(-1)).not.toEqual(corner)
  })
})
