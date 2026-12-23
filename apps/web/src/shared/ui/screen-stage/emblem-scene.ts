import {
  CapsuleGeometry,
  CatmullRomCurve3,
  Color,
  DirectionalLight,
  ExtrudeGeometry,
  Group,
  LatheGeometry,
  Mesh,
  MeshPhysicalMaterial,
  NeutralToneMapping,
  PerspectiveCamera,
  PMREMGenerator,
  Scene,
  Shape,
  SphereGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
  WebGLRenderer,
  type BufferGeometry,
  type WebGLRenderTarget
} from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { admitsEmblem, timeDraw } from './drawing-power'
import { glyphStrokes } from './glyph-strokes'

type Piece = {
  group: Group
  materials: MeshPhysicalMaterial[]
  home: Vector3
  /** Where the piece is thrown when the emblem comes apart. */
  away: Vector3
  offset: Vector3
  velocity: Vector3
  twist: number
  twistVelocity: number
  glow: number
  /** An eye of the Android head, which blinks. */
  eye?: boolean
}

const asleepColor = new Color('#343a44')
const eyeColor = new Color('#f4f7fb')
const cameraDistance = 9
const fieldOfView = 28
/** The radius the pieces fill around the middle, in the scene's units. */
const emblemRadius = 1.32
const restYaw = -0.4
const restPitch = 0.14
const fullTurn = Math.PI * 2

const enamel = () =>
  new MeshPhysicalMaterial({
    color: asleepColor.clone(),
    roughness: 0.28,
    metalness: 0.05,
    clearcoat: 1,
    clearcoatRoughness: 0.16,
    envMapIntensity: 0.7
  })

const piece = (home: Vector3, away: Vector3, geometries: BufferGeometry[], options: { eye?: boolean } = {}): Piece => {
  const group = new Group()
  const material = enamel()
  for (const geometry of geometries) group.add(new Mesh(geometry, material))
  group.position.copy(home)
  return {
    group,
    materials: [material],
    home,
    away: away.lengthSq() > 0 ? away.clone().normalize() : new Vector3(0, 0, 1),
    offset: new Vector3(),
    velocity: new Vector3(),
    twist: 0,
    twistVelocity: 0,
    glow: 0,
    ...options
  }
}

/** Four panes, in the order a light walks around them. */
const windowsPieces = (): Piece[] => {
  const half = 0.47
  const corner = 0.07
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
  const geometry = new ExtrudeGeometry(shape, {
    depth: 0.16,
    bevelEnabled: true,
    bevelSize: 0.035,
    bevelThickness: 0.035,
    bevelSegments: 4,
    curveSegments: 8
  })
  geometry.translate(0, 0, -0.08)
  return [
    [-1, 1],
    [1, 1],
    [1, -1],
    [-1, -1]
  ].map(([x, y]) => {
    const home = new Vector3(x * 0.56, y * 0.56, 0)
    return piece(home, new Vector3(x, y, 0.8), [geometry])
  })
}

/** The Android head: a dome, two antennas and two eyes. */
const androidPieces = (): Piece[] => {
  const lift = -0.5
  const profile = Array.from({ length: 25 }, (_value, index) => {
    const angle = (Math.PI / 2) * (1 - index / 24)
    return new Vector2(Math.cos(angle) * 1.2, Math.sin(angle) * 1.2)
  })
  profile.push(new Vector2(1.19, -0.05), new Vector2(1.14, -0.09), new Vector2(0, -0.09))
  const dome = piece(new Vector3(0, lift, 0), new Vector3(0, -1, 0.2), [new LatheGeometry(profile, 72)])
  const antennas = [-1, 1].map(side => {
    const lean = new Vector3(side * Math.sin(0.56), Math.cos(0.56), 0)
    const geometry = new CapsuleGeometry(0.062, 0.42, 8, 18)
    geometry.rotateZ(-side * 0.56)
    return piece(
      lean
        .clone()
        .multiplyScalar(1.38)
        .add(new Vector3(0, lift, 0)),
      lean,
      [geometry]
    )
  })
  const eyes = [-1, 1].map(side => {
    const place = new Vector3(side * 0.42, 0.52, 0)
    place.z = Math.sqrt(1.2 ** 2 - place.x ** 2 - place.y ** 2) * 0.985
    return piece(
      place.add(new Vector3(0, lift, 0)),
      new Vector3(side * 0.4, 0.2, 1),
      [new SphereGeometry(0.1, 24, 16)],
      {
        eye: true
      }
    )
  })
  return [antennas[0], antennas[1], dome, ...eyes]
}

/** Any other icon: its strokes as bent tubes. */
const tubePieces = (glyph: SVGSVGElement): Piece[] => {
  const strokes = glyphStrokes([...glyph.querySelectorAll<SVGPathElement>('path')])
  const all = strokes.flatMap(stroke => stroke.points)
  if (!all.length) return []
  const xs = all.map(point => point.x)
  const ys = all.map(point => point.y)
  const middle = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 }
  const extent = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 1)
  const scale = 2.15 / extent
  const thickness = 0.088
  return strokes.map(({ points, closed }) => {
    const path = points.map(point => new Vector3((point.x - middle.x) * scale, (middle.y - point.y) * scale, 0))
    const home = path.reduce((sum, point) => sum.add(point), new Vector3()).divideScalar(path.length)
    const local = path.map(point => point.clone().sub(home))
    const away = new Vector3(home.x, home.y, 0.5)
    if (local.length < 3) return piece(home, away, [new SphereGeometry(thickness * 1.25, 20, 14)])
    const curve = new CatmullRomCurve3(local, closed, 'centripetal')
    const geometries: BufferGeometry[] = [new TubeGeometry(curve, local.length * 3, thickness, 14, closed)]
    if (!closed) {
      for (const end of [local[0], local[local.length - 1]]) {
        const cap = new SphereGeometry(thickness, 16, 12)
        cap.translate(end.x, end.y, end.z)
        geometries.push(cap)
      }
    }
    return piece(home, away, geometries)
  })
}

const piecesFor = (icon: string, glyph: SVGSVGElement | null) => {
  if (icon === 'windows') return windowsPieces()
  if (icon === 'android') return androidPieces()
  return glyph ? tubePieces(glyph) : []
}

/** `asleep` stays still, `awake` waits with a light walking over its pieces, `leaving` comes apart towards the viewer. */
export type EmblemState = 'asleep' | 'awake' | 'leaving'

type EmblemParts = [
  canvas: HTMLCanvasElement,
  context: WebGL2RenderingContext,
  place: HTMLElement,
  icon: string,
  glyph: SVGSVGElement | null
]

/**
 * A machine's logo as an object to play with while there is nothing else to do: it turns towards the pointer, spins
 * when dragged and comes apart and back together on a click. It draws only while something on it moves.
 */
export class EmblemScene {
  private readonly renderer: WebGLRenderer
  private readonly scene = new Scene()
  private readonly camera = new PerspectiveCamera(fieldOfView, 1, 0.1, 40)
  private readonly root = new Group()
  private readonly rim = new DirectionalLight('#ffffff', 2.4)
  private readonly environment: WebGLRenderTarget
  private readonly pieces: Piece[]
  private readonly accent = new Color()
  /** The accent as an unlit piece has it, so the one that lights up stands out. */
  private readonly accentShade = new Color()
  private state: EmblemState = 'asleep'
  private wake = 0
  private time = 0
  private yaw = restYaw - 0.7
  private pitch = restPitch
  private yawVelocity = 0
  private pitchVelocity = 0
  private readonly lean = { x: 0, y: 0 }
  private drag: { x: number; y: number; moved: number } | null = null
  private frame = 0
  private lastFrameAt = 0
  private visible = true
  private opened = false
  private disposed = false

  /** Builds an emblem without holding the page up, or resolves to null where it would not run smoothly. */
  static async open(...parts: EmblemParts) {
    const emblem = new EmblemScene(...parts)
    const { renderer, scene, camera } = emblem
    await renderer.compileAsync(scene, camera)
    const render = () => renderer.render(scene, camera)
    const smooth = !emblem.disposed && admitsEmblem(Math.min(...[1, 2, 3].map(() => timeDraw(parts[1], render))))
    if (smooth) {
      emblem.opened = true
      emblem.start()
      return emblem
    }
    emblem.dispose()
    return null
  }

  private constructor(
    private readonly canvas: HTMLCanvasElement,
    context: WebGL2RenderingContext,
    /** The element the emblem fills. */
    private readonly place: HTMLElement,
    icon: string,
    glyph: SVGSVGElement | null
  ) {
    this.renderer = new WebGLRenderer({ canvas, context, alpha: true })
    this.renderer.toneMapping = NeutralToneMapping
    const generator = new PMREMGenerator(this.renderer)
    this.environment = generator.fromScene(new RoomEnvironment(), 0.04)
    generator.dispose()
    this.scene.environment = this.environment.texture
    const key = new DirectionalLight('#ffffff', 1.5)
    key.position.set(2.5, 4, 5)
    this.rim.position.set(-4, 1.5, -3)
    this.scene.add(key, this.rim, this.root)
    this.camera.position.z = cameraDistance
    this.pieces = piecesFor(icon, glyph)
    if (!this.pieces.length) throw new Error('The icon has no shape to build.')
    for (const item of this.pieces) {
      // It gathers itself when it appears.
      item.offset.copy(item.away).multiplyScalar(0.5)
      this.root.add(item.group)
    }
    this.readTones()
    this.resize()
  }

  setState(state: EmblemState) {
    if (state === 'leaving' && this.state !== 'leaving') this.throwPieces(9)
    this.state = state
    this.start()
  }

  readTones() {
    const [hue = 0, saturation = 0, lightness = 0] = (
      getComputedStyle(this.canvas)
        .getPropertyValue('--primary')
        .match(/-?[\d.]+/g) ?? []
    ).map(Number)
    this.accent.setHSL(hue / 360, saturation / 100, lightness / 100, 'srgb')
    this.accentShade.copy(this.accent).multiplyScalar(0.42)
    this.rim.color.copy(this.accent)
    this.start()
  }

  resize() {
    const box = this.canvas.getBoundingClientRect()
    const place = this.place.getBoundingClientRect()
    if (!box.width || !box.height) return
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    this.renderer.setSize(box.width, box.height, false)
    this.camera.aspect = box.width / box.height
    this.camera.updateProjectionMatrix()
    const unitsPerPixel = (2 * cameraDistance * Math.tan((fieldOfView * Math.PI) / 360)) / box.height
    this.root.scale.setScalar(((place.width / 2) * unitsPerPixel) / emblemRadius)
    this.root.position.set(
      (place.left + place.width / 2 - box.left - box.width / 2) * unitsPerPixel,
      (box.top + box.height / 2 - place.top - place.height / 2) * unitsPerPixel,
      0
    )
    this.start()
  }

  /** Turns towards a pointer, given from -1 to 1 across the stage, or back when it left. */
  lookAt(at: { x: number; y: number } | null) {
    this.lean.x = at?.x ?? 0
    this.lean.y = at?.y ?? 0
    this.start()
  }

  grab(x: number, y: number) {
    this.drag = { x, y, moved: 0 }
    this.yawVelocity = 0
    this.pitchVelocity = 0
    this.start()
  }

  pull(x: number, y: number) {
    const { drag } = this
    if (!drag) return
    const [dx, dy] = [x - drag.x, y - drag.y]
    this.drag = { x, y, moved: drag.moved + Math.hypot(dx, dy) }
    this.yaw += dx * 0.012
    this.pitch = Math.max(-1.2, Math.min(1.2, this.pitch + dy * 0.01))
    this.yawVelocity = dx * 0.55
    this.pitchVelocity = dy * 0.3
  }

  /** Lets go. Without a pull in between it was a click, which knocks the emblem apart. */
  drop() {
    if (this.drag && this.drag.moved < 5) this.throwPieces(5.5)
    this.drag = null
    this.start()
  }

  setVisible(visible: boolean) {
    this.visible = visible
    if (visible) this.start()
  }

  dispose() {
    this.disposed = true
    cancelAnimationFrame(this.frame)
    for (const item of this.pieces) {
      item.group.traverse(child => {
        if (child instanceof Mesh) (child.geometry as BufferGeometry).dispose()
      })
      for (const material of item.materials) material.dispose()
    }
    this.environment.dispose()
    this.renderer.dispose()
  }

  private throwPieces(force: number) {
    this.pieces.forEach((item, index) => {
      item.velocity.addScaledVector(item.away, force * (0.8 + ((index * 37) % 10) / 25))
      item.twistVelocity += (index % 2 ? 1 : -1) * force * 0.9
    })
  }

  private start() {
    if (this.frame || this.disposed || !this.opened) return
    this.lastFrameAt = performance.now()
    this.frame = requestAnimationFrame(this.tick)
  }

  private readonly tick = (now: number) => {
    this.frame = 0
    if (this.disposed || !this.visible || document.visibilityState !== 'visible') return
    const seconds = Math.max(0, Math.min((now - this.lastFrameAt) / 1000, 1 / 24))
    this.lastFrameAt = now
    const moving = this.advance(seconds)
    this.renderer.render(this.scene, this.camera)
    if (moving) this.frame = requestAnimationFrame(this.tick)
  }

  /** Moves everything on and says whether anything still moves. */
  private advance(seconds: number) {
    const awake = this.state !== 'asleep'
    this.time += seconds
    this.wake += ((awake ? 1 : 0) - this.wake) * (1 - Math.exp(-seconds / 0.35))

    if (!this.drag) {
      const sway = Math.sin(this.time * 0.9) * 0.32 * this.wake
      const target = restYaw + this.lean.x * 0.45 + sway
      const nearest = target + Math.round((this.yaw - target) / fullTurn) * fullTurn
      this.yawVelocity += ((nearest - this.yaw) * 13 - this.yawVelocity * 3.4) * seconds
      this.pitchVelocity += ((restPitch + this.lean.y * 0.3 - this.pitch) * 16 - this.pitchVelocity * 5) * seconds
      this.yaw += this.yawVelocity * seconds
      this.pitch += this.pitchVelocity * seconds
    }
    this.root.rotation.set(this.pitch, this.yaw, 0)

    let motion = Math.abs(this.yawVelocity) + Math.abs(this.pitchVelocity)
    const lit = Math.floor(this.time * 3.2) % this.pieces.length
    const together = this.state !== 'leaving'
    this.pieces.forEach((item, index) => {
      if (together) item.velocity.addScaledVector(item.offset, -95 * seconds)
      item.velocity.multiplyScalar(Math.exp(-seconds * (together ? 7.5 : 1.5)))
      item.offset.addScaledVector(item.velocity, seconds)
      if (together) item.twistVelocity += -item.twist * 80 * seconds
      item.twistVelocity *= Math.exp(-seconds * (together ? 6.5 : 1))
      item.twist += item.twistVelocity * seconds
      item.group.position.copy(item.home).add(item.offset)
      item.group.position.z += Math.sin(this.time * 2.6 - index * 0.8) * 0.045 * this.wake
      item.group.rotation.set(item.twist * 0.6, item.twist, 0)
      motion += item.velocity.length() + Math.abs(item.twistVelocity) + item.offset.length()

      const glow = awake ? Number(index === lit) : 0
      item.glow += (glow - item.glow) * (1 - Math.exp(-seconds / (glow > item.glow ? 0.09 : 0.4)))
      if (item.eye) {
        // Eyes open once it wakes, and blink.
        const blink = Math.sin(this.time * 1.3) > 0.985 ? 0.12 : 1
        item.group.scale.y += ((awake ? blink : 0.12) - item.group.scale.y) * (1 - Math.exp(-seconds / 0.05))
      }
      for (const material of item.materials) {
        if (item.eye) material.color.copy(eyeColor)
        else material.color.copy(asleepColor).lerp(this.accentShade, this.wake)
        material.emissive.copy(item.eye ? eyeColor : this.accent)
        material.emissiveIntensity = item.eye ? 0.25 * this.wake : item.glow * 0.5
      }
    })
    return awake || this.drag !== null || this.wake > 0.01 || motion > 0.02
  }
}
