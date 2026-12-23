import { Shape, SphereGeometry, Vector2, Vector3 } from 'three'
import {
  bar,
  curveThrough,
  cushion,
  ease,
  Part,
  piece,
  reshape,
  softTube,
  type EmblemModel,
  type Piece
} from './shapes'

const polar = (angle: number, radius: number) => new Vector3(Math.cos(angle) * radius, Math.sin(angle) * radius, 0)

/** Four panes, in the order a light walks around them. */
export const windows = (): EmblemModel => {
  const half = 0.505
  const corner = 0.1
  const shape = new Shape()
  shape.moveTo(-half + corner, -half)
  shape.lineTo(half - corner, -half)
  shape.quadraticCurveTo(half, -half, half, -half + corner)
  shape.lineTo(half, half - corner)
  shape.quadraticCurveTo(half, half, half - corner, half)
  shape.lineTo(-half + corner, half)
  shape.quadraticCurveTo(-half, half, -half, half - corner)
  shape.lineTo(-half, -half + corner)
  shape.quadraticCurveTo(-half, -half, -half + corner, -half)
  return {
    pieces: [
      [-1, 1],
      [1, 1],
      [1, -1],
      [-1, -1]
    ].map(([x, y]) =>
      piece(new Vector3(x * 0.56, y * 0.56, 0), new Vector3(x, y, 0.8), new Part(cushion(shape, 0.3, 0.07)))
    )
  }
}

/** Three friends in a circle, who turn around together. */
export const ubuntu = (): EmblemModel => {
  const third = (Math.PI * 2) / 3
  const ring = 0.84
  const pieces = [0, 1, 2].flatMap((index): Piece[] => {
    const headAngle = Math.PI / 2 + index * third
    const armAngle = headAngle + third / 2
    const middle = polar(armAngle, ring)
    const arm = Array.from({ length: 13 }, (_value, step) => {
      const point = polar(armAngle + (step / 12 - 0.5) * (third - 0.74), ring).sub(middle)
      return [point.x, point.y] as const
    })
    return [
      piece(polar(headAngle, ring + 0.14), polar(headAngle, 1), new Part(new SphereGeometry(0.25, 36, 24), 'bright')),
      piece(middle, polar(armAngle, 1), new Part(bar(arm, 0.17)))
    ]
  })
  let turn = 0
  return {
    pieces,
    animate: ({ seconds, wake, near }, body) => {
      turn += seconds * wake * (0.25 + near * 0.9)
      body.rotation.z = -turn
    }
  }
}

/** The swirl of Debian, as one stroke that starts thin inside and ends thin outside. */
export const debian = (): EmblemModel => {
  const turns = Math.PI * 3.7
  const points = Array.from({ length: 48 }, (_value, index) => {
    const along = index / 47
    const point = polar(-0.4 + along * turns, 0.16 + 0.98 * along ** 0.85)
    return [point.x - 0.04, point.y, (1 - along) * 0.34] as const
  })
  const swirl = softTube(curveThrough(points), along => 0.02 + 0.175 * Math.sin(Math.PI * along ** 0.8) ** 0.75, {
    segments: 220,
    sides: 24
  })
  let turn = 0
  return {
    pieces: [piece(new Vector3(), new Vector3(0, 0, 1), new Part(swirl))],
    animate: ({ seconds, wake, near }, body) => {
      turn += seconds * wake * (0.3 + near * 1.4)
      body.rotation.z = -turn
    }
  }
}

/** The speech bubble of Fedora with its looped f. */
export const fedora = (): EmblemModel => {
  const radius = 1.14
  const corner = 0.26
  const bubble = new Shape()
  bubble.moveTo(0, -radius)
  bubble.absarc(0, 0, radius, -Math.PI / 2, Math.PI, false)
  bubble.lineTo(-radius, -radius + corner)
  bubble.quadraticCurveTo(-radius, -radius, -radius + corner, -radius)
  bubble.lineTo(0, -radius)
  const loop = 0.31
  const arc = (x: number, y: number, from: number, to: number) =>
    Array.from({ length: 11 }, (_value, index) => {
      const angle = from + ((to - from) * index) / 10
      return [x + Math.cos(angle) * loop, y + Math.sin(angle) * loop] as const
    })
  const stem = bar(
    [
      ...arc(loop + 0.06, 0.32, 0.72, Math.PI),
      [0.06, 0],
      ...arc(0.06 - loop, -0.38, 0, -Math.PI * 1.5),
      [0.06, -0.07],
      [0.42, -0.07]
    ],
    0.105,
    160
  )
  return {
    pieces: [
      piece(new Vector3(), new Vector3(0, 0, -1), new Part(cushion(bubble, 0.42, 0.15))),
      piece(new Vector3(0, 0.02, 0.24), new Vector3(0, 0.2, 1), new Part(stem, 'pale'))
    ]
  }
}

/** The hat of Red Hat. It is tipped to the pointer that comes near. */
export const redhat = (): EmblemModel => {
  const crown = reshape(new SphereGeometry(1, 72, 48), point => {
    const { x, y, z } = point
    const top = Math.max(0, y)
    // Straight sides, a crease along the top and a pinch on both sides of the front.
    const side = 1 - 0.14 * top
    const pinch = 1 - 0.3 * top * Math.max(0, z) * Math.exp(-(((Math.abs(x) - 0.6) / 0.35) ** 2))
    const crease = 0.2 * top ** 2 * Math.exp(-((x / 0.24) ** 2)) * (0.75 + 0.25 * z)
    point.set(
      x * 0.74 * side * pinch,
      Math.sign(y) * Math.abs(y) ** 0.72 * (y > 0 ? 1.02 : 0.1) - crease,
      z * 0.84 * side
    )
  })
  const brimCurve = (x: number, z: number) => 0.1 * x * x + (z > 0 ? -0.16 : 0.1) * z * z
  const brim = reshape(new SphereGeometry(1, 96, 40), point => {
    const x = point.x * 1.2
    const z = point.z * 1.3
    const edge = Math.hypot(point.x, point.z)
    point.set(x, point.y * (0.05 + 0.035 * edge ** 6) * 1.2 + brimCurve(x, z), z)
  })
  const band = softTube(
    curveThrough(
      Array.from({ length: 32 }, (_value, index) => {
        const angle = (index / 32) * Math.PI * 2
        return [Math.cos(angle) * 0.735, 0.12, Math.sin(angle) * 0.835] as const
      }),
      true
    ),
    () => 0.095,
    { segments: 128, closed: true }
  )
  const pieces = [
    piece(new Vector3(0, -0.42, 0), new Vector3(0, 1, 0), new Part(crown)),
    piece(new Vector3(0, -0.42, 0), new Vector3(0, 0.3, 1), new Part(band, 'ink')),
    piece(new Vector3(0, -0.46, 0), new Vector3(0, -1, 0), new Part(brim))
  ]
  let tip = 0
  return {
    pieces,
    animate: ({ seconds, near, wake }, body) => {
      tip += (near * wake - tip) * ease(seconds, 0.16)
      body.rotation.set(0.1 + tip * 0.3, 0, -0.14 - tip * 0.22)
      body.position.y = tip * 0.1
    }
  }
}

/** The peak of Arch on its two legs. */
export const arch = (): EmblemModel => {
  const bottom = -1.12
  const height = 2.3
  const gap = 0.045
  const outer = (y: number) => 1.16 * ((bottom + height - y) / height) ** 1.12
  const archTop = -0.28
  const inner = (y: number) => (y >= archTop ? 0 : 0.36 * Math.sqrt(1 - ((y - bottom) / (archTop - bottom)) ** 2.4))
  const slab = (from: number, to: number, side: -1 | 0 | 1) => {
    const steps = Array.from({ length: 15 }, (_value, index) => from + ((to - from) * index) / 14)
    const right = steps.map(y => new Vector2(outer(y), y))
    const left = side ? steps.map(y => new Vector2(inner(y), y)) : steps.map(y => new Vector2(-outer(y), y))
    const outline = [...right, ...left.toReversed()].map(point => new Vector2(point.x * (side || 1), point.y))
    const middle = outline.reduce((sum, point) => sum.add(point), new Vector2()).divideScalar(outline.length)
    const shape = new Shape(outline.map(point => point.clone().sub(middle)))
    return piece(
      new Vector3(middle.x, middle.y, 0),
      new Vector3(middle.x, middle.y, 0.4),
      new Part(cushion(shape, 0.46, 0.05))
    )
  }
  return {
    pieces: [slab(archTop + gap, bottom + height - 0.02, 0), slab(bottom, archTop, 1), slab(bottom, archTop, -1)]
  }
}
