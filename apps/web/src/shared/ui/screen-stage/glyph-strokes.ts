export type GlyphPoint = { x: number; y: number }
export type GlyphStroke = { points: GlyphPoint[]; closed: boolean }

/** The part of `SVGGeometryElement` that measures a path. */
export type MeasuredPath = {
  getTotalLength: () => number
  getPointAtLength: (at: number) => GlyphPoint
}

const step = 0.4
const distance = (a: GlyphPoint, b: GlyphPoint) => Math.hypot(a.x - b.x, a.y - b.y)

/**
 * The strokes of an outline icon as points, for bending into tubes. One path can hold several strokes: its length does
 * not count the jump between them, so two neighbouring samples lie further apart than a step.
 */
export const glyphStrokes = (paths: readonly MeasuredPath[]): GlyphStroke[] =>
  paths.flatMap(path => {
    const length = path.getTotalLength()
    const samples = Math.max(1, Math.ceil(length / step))
    const strokes: GlyphPoint[][] = [[]]
    for (let index = 0; index <= samples; index++) {
      const { x, y } = path.getPointAtLength((length * index) / samples)
      const stroke = strokes[strokes.length - 1]
      const previous = stroke[stroke.length - 1]
      if (previous && distance(previous, { x, y }) > step * 1.5) strokes.push([{ x, y }])
      else stroke.push({ x, y })
    }
    return strokes
      .filter(points => points.length > 0)
      .map(points => {
        const closed = points.length > 4 && distance(points[0], points[points.length - 1]) < step * 0.5
        return { points: closed ? points.slice(0, -1) : points, closed }
      })
  })
