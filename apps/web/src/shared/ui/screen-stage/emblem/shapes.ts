import {
  CatmullRomCurve3,
  Color,
  ExtrudeGeometry,
  Group,
  Mesh,
  MeshPhysicalMaterial,
  SphereGeometry,
  TubeGeometry,
  Vector3,
  type BufferGeometry,
  type Curve,
  type Object3D,
  type Shape
} from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'

/**
 * What a part is made of. Every tone comes from the accent, so an emblem follows the color a person picked: `body` is
 * its shade, `bright` the accent itself, `pale` nearly white, `ink` nearly black, `eye` white.
 */
export type Tone = 'body' | 'bright' | 'pale' | 'ink' | 'eye'

/** The tones while the machine is off. */
const asleepTones: Record<Tone, Color> = {
  body: new Color('#343a44'),
  bright: new Color('#4b535f'),
  pale: new Color('#7d8591'),
  ink: new Color('#14171c'),
  eye: new Color('#f4f7fb')
}
const white = new Color('#f4f7fb')

/** The tones of an accent while the machine is awake. */
export const awakeTones = (accent: Color): Record<Tone, Color> => ({
  body: accent.clone().multiplyScalar(0.42),
  bright: accent.clone(),
  pale: accent.clone().lerp(white, 0.82),
  ink: asleepTones.ink,
  eye: white
})

/** A mesh that knows its tone. */
export class Part extends Mesh<BufferGeometry, MeshPhysicalMaterial> {
  constructor(
    geometry: BufferGeometry,
    readonly tone: Tone = 'body'
  ) {
    super(
      geometry,
      new MeshPhysicalMaterial({
        color: asleepTones[tone].clone(),
        roughness: 0.28,
        metalness: 0.05,
        clearcoat: 1,
        clearcoatRoughness: 0.16,
        envMapIntensity: 0.7
      })
    )
  }

  paint(tones: Record<Tone, Color>, accent: Color, wake: number, glow: number) {
    const { color, emissive } = this.material
    color.copy(asleepTones[this.tone]).lerp(tones[this.tone], wake)
    emissive.copy(this.tone === 'eye' ? white : accent)
    this.material.emissiveIntensity = this.emission(wake, glow)
  }

  private emission(wake: number, glow: number) {
    if (this.tone === 'eye') return 0.25 * wake
    // Ink stays dark, or the lit screens and pupils would fade into the rest.
    return this.tone === 'ink' ? 0 : glow * 0.5
  }
}

/** A part of an emblem that flies off on its own when the emblem comes apart. */
export type Piece = {
  group: Group
  parts: Part[]
  home: Vector3
  /** Where the piece is thrown. */
  away: Vector3
  offset: Vector3
  velocity: Vector3
  twist: number
  twistVelocity: number
  glow: number
}

/** What a model reacts to in one frame. */
export type Pose = {
  time: number
  seconds: number
  /** From 0 while the machine is off to 1. */
  wake: number
  /** Where the pointer is, from -1 to 1 across the stage. */
  look: { x: number; y: number }
  /** From 0 to 1 while the pointer is on the emblem. */
  near: number
  /** How fast the emblem turns around itself. */
  spin: number
}

export type EmblemModel = {
  pieces: Piece[]
  /** Moves its joints on. The scene moves the pieces themselves. */
  animate?: (pose: Pose, body: Object3D) => void
  /** Its own answer to a click, instead of coming apart. */
  poke?: () => void
  /** It moves while the machine is off, too. */
  restless?: boolean
  /** Without the light that walks over the pieces of an awake emblem. */
  unlit?: boolean
}

export const at = <T extends Object3D>(object: T, x: number, y: number, z: number) => {
  object.position.set(x, y, z)
  return object
}

/** Puts objects into a group, which turns around the given point. */
export const joint = (x: number, y: number, z: number, ...objects: Object3D[]) =>
  at(new Group().add(...objects), x, y, z)

const partsOf = (group: Group) => {
  const parts: Part[] = []
  group.traverse(child => {
    if (child instanceof Part) parts.push(child)
  })
  return parts
}

export const piece = (home: Vector3, away: Vector3, ...objects: Object3D[]): Piece => {
  const group = new Group().add(...objects)
  group.position.copy(home)
  return {
    group,
    parts: partsOf(group),
    home,
    away: away.lengthSq() > 0 ? away.clone().normalize() : new Vector3(0, 0, 1),
    offset: new Vector3(),
    velocity: new Vector3(),
    twist: 0,
    twistVelocity: 0,
    glow: 0
  }
}

/** Shades a reshaped geometry as one surface, without a seam. */
const smooth = (geometry: BufferGeometry) => {
  geometry.deleteAttribute('uv')
  geometry.deleteAttribute('normal')
  const merged = mergeVertices(geometry, 1e-4)
  merged.computeVertexNormals()
  geometry.dispose()
  return merged
}

/** Moves every point of a geometry. */
export const reshape = (geometry: BufferGeometry, move: (point: Vector3) => void) => {
  const { position } = geometry.attributes
  const point = new Vector3()
  for (let index = 0; index < position.count; index++) {
    move(point.fromBufferAttribute(position, index))
    position.setXYZ(index, point.x, point.y, point.z)
  }
  return smooth(geometry)
}

/** An ellipsoid, wider at the bottom and narrower at the top with a `taper` above 0. */
export const blob = (x: number, y: number, z: number, taper = 0) =>
  reshape(new SphereGeometry(1, 72, 48), point => {
    const width = 1 - taper * point.y
    point.set(point.x * x * width, point.y * y, point.z * z * width)
  })

/** A round bar along a curve, as thick as `radius` says from its start (0) to its end (1). */
export const softTube = (
  curve: Curve<Vector3>,
  radius: (along: number) => number,
  { segments = 96, sides = 20, closed = false } = {}
) => {
  const geometry = new TubeGeometry(curve, segments, 1, sides, closed)
  const { position } = geometry.attributes
  const point = new Vector3()
  const middle = new Vector3()
  for (let ring = 0; ring <= segments; ring++) {
    const along = ring / segments
    curve.getPointAt(closed && ring === segments ? 0 : along, middle)
    // A half ball at each open end.
    const end = closed ? 1 : Math.min(ring, segments - ring)
    const size = end === 0 ? 0.001 : radius(along)
    for (let side = 0; side <= sides; side++) {
      const index = ring * (sides + 1) + side
      point.fromBufferAttribute(position, index).sub(middle).multiplyScalar(size).add(middle)
      position.setXYZ(index, point.x, point.y, point.z)
    }
  }
  return smooth(geometry)
}

export const curveThrough = (points: readonly (readonly [number, number, number?])[], closed = false) =>
  new CatmullRomCurve3(
    points.map(([x, y, z = 0]) => new Vector3(x, y, z)),
    closed,
    'centripetal'
  )

/** Rounds the ends of a bar that keeps `thickness` in between. */
const roundEnds =
  (thickness: number, length: number) =>
  (along: number): number => {
    const toEnd = Math.min(along, 1 - along) * length
    if (toEnd >= thickness) return thickness
    return Math.sqrt(Math.max(0, thickness ** 2 - (thickness - toEnd) ** 2))
  }

/** A bar of one thickness with round ends. */
export const bar = (points: readonly (readonly [number, number, number?])[], thickness: number, segments = 72) => {
  const curve = curveThrough(points)
  return softTube(curve, roundEnds(thickness, curve.getLength()), { segments, sides: 16 })
}

/** A flat shape as a cushion, `depth` thick around the middle. */
export const cushion = (shape: Shape, depth: number, bevel: number) => {
  const geometry = new ExtrudeGeometry(shape, {
    depth: depth - bevel * 2,
    bevelEnabled: true,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelOffset: -bevel,
    bevelSegments: 8,
    curveSegments: 32
  })
  geometry.translate(0, 0, bevel - depth / 2)
  return geometry
}

export const box = (width: number, height: number, depth: number, radius: number) =>
  new RoundedBoxGeometry(width, height, depth, 6, radius)

/** How far something eases towards its goal in a frame, closing most of the gap in `time` seconds. */
export const ease = (seconds: number, time: number) => 1 - Math.exp(-seconds / time)

/** 1 for open eyes, and nearly shut for the moment of a blink. */
export const blink = (time: number) => (Math.sin(time * 1.3) > 0.985 ? 0.12 : 1)
