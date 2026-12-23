import {
  Color,
  DirectionalLight,
  Group,
  NeutralToneMapping,
  PerspectiveCamera,
  PMREMGenerator,
  Scene,
  WebGLRenderer,
  type WebGLRenderTarget
} from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { modelFor } from './emblem/models'
import { awakeTones, ease, type EmblemModel, type Piece, type Pose } from './emblem/shapes'

const cameraDistance = 9
const fieldOfView = 28
/** The radius the pieces fill around the middle, in the scene's units. */
const emblemRadius = 1.32
const restYaw = -0.4
const restPitch = 0.14
const fullTurn = Math.PI * 2

/** `asleep` rests, `awake` waits and moves in its own way, `leaving` comes apart towards the viewer. */
export type EmblemState = 'asleep' | 'awake' | 'leaving'

type EmblemParts = [canvas: HTMLCanvasElement, context: WebGL2RenderingContext, place: HTMLElement, icon: string]

/**
 * A machine's logo as an object to play with while there is nothing else to do: it turns towards the pointer, spins
 * when dragged and answers a click, by coming apart and back together unless its model knows better. It draws only
 * while something on it moves.
 */
export class EmblemScene {
  private readonly renderer: WebGLRenderer
  private readonly scene = new Scene()
  private readonly camera = new PerspectiveCamera(fieldOfView, 1, 0.1, 40)
  private readonly root = new Group()
  /** What a model moves as a whole, inside the turn and the size of the root. */
  private readonly body = new Group()
  private readonly rim = new DirectionalLight('#ffffff', 2.4)
  private readonly environment: WebGLRenderTarget
  private readonly model: EmblemModel
  private readonly accent = new Color()
  private tones = awakeTones(this.accent)
  private state: EmblemState = 'asleep'
  private yaw = restYaw - 0.7
  private pitch = restPitch
  private yawVelocity = 0
  private pitchVelocity = 0
  private readonly lean = { x: 0, y: 0 }
  private attended = false
  private readonly pose: Pose = { time: 0, seconds: 0, wake: 0, look: { x: 0, y: 0 }, near: 0, spin: 0 }
  private drag: { x: number; y: number; moved: number } | null = null
  private frame = 0
  private lastFrameAt = 0
  private visible = true
  private opened = false
  private disposed = false

  /** Builds an emblem without holding the page up. */
  static async open(...parts: EmblemParts) {
    const emblem = new EmblemScene(...parts)
    const { renderer, scene, camera } = emblem
    await renderer.compileAsync(scene, camera)
    emblem.opened = true
    emblem.start()
    return emblem
  }

  private constructor(
    private readonly canvas: HTMLCanvasElement,
    context: WebGL2RenderingContext,
    /** The element the emblem fills. */
    private readonly place: HTMLElement,
    icon: string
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
    this.root.add(this.body)
    this.model = modelFor(icon)
    for (const item of this.model.pieces) {
      // It gathers itself when it appears.
      item.offset.copy(item.away).multiplyScalar(0.5)
      this.body.add(item.group)
    }
    this.readTones()
    this.resize()
  }

  setState(state: EmblemState) {
    if (state === 'leaving' && this.state !== 'leaving') this.knock(9)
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
    this.tones = awakeTones(this.accent)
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

  /** Knows whether the pointer is on the emblem itself. */
  attend(attended: boolean) {
    this.attended = attended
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

  /** Lets go. Without a pull in between it was a click. */
  drop() {
    if (this.drag && this.drag.moved < 5) this.knock(5.5)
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
    for (const part of this.model.pieces.flatMap(item => item.parts)) {
      part.geometry.dispose()
      part.material.dispose()
    }
    this.environment.dispose()
    this.renderer.dispose()
  }

  private knock(force: number) {
    if (this.model.poke) {
      this.model.poke()
      return
    }
    this.model.pieces.forEach((item, index) => {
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
    const { model, pose } = this
    pose.seconds = seconds
    pose.time += seconds
    pose.wake += (Number(awake) - pose.wake) * ease(seconds, 0.35)
    pose.near += (Number(this.attended) - pose.near) * ease(seconds, 0.14)
    pose.look.x += (this.lean.x - pose.look.x) * ease(seconds, 0.12)
    pose.look.y += (this.lean.y - pose.look.y) * ease(seconds, 0.12)
    this.turn(seconds)
    pose.spin = this.yawVelocity
    model.animate?.(pose, this.body)

    const lit = model.unlit ? -1 : Math.floor(pose.time * 3.2) % model.pieces.length
    let motion = Math.abs(this.yawVelocity) + Math.abs(this.pitchVelocity)
    motion += Math.abs(Number(this.attended) - pose.near)
    motion += Math.abs(this.lean.x - pose.look.x) + Math.abs(this.lean.y - pose.look.y)
    model.pieces.forEach((item, index) => {
      this.settle(item, seconds)
      item.group.position.copy(item.home).add(item.offset)
      item.group.position.z += Math.sin(pose.time * 2.6 - index * 0.8) * 0.045 * pose.wake
      item.group.rotation.set(item.twist * 0.6, item.twist, 0)
      motion += item.velocity.length() + Math.abs(item.twistVelocity) + item.offset.length()

      if (!model.unlit) {
        const glow = awake ? Number(index === lit) : 0
        item.glow += (glow - item.glow) * ease(seconds, glow > item.glow ? 0.09 : 0.4)
      }
      for (const part of item.parts) part.paint(this.tones, this.accent, pose.wake, item.glow)
    })
    return awake || model.restless === true || this.drag !== null || pose.wake > 0.01 || motion > 0.02
  }

  /** Turns the emblem back to the viewer, or towards the pointer. */
  private turn(seconds: number) {
    if (!this.drag) {
      const { time, wake } = this.pose
      const sway = Math.sin(time * 0.9) * 0.32 * wake
      const target = restYaw + this.lean.x * 0.45 + sway
      const nearest = target + Math.round((this.yaw - target) / fullTurn) * fullTurn
      this.yawVelocity += ((nearest - this.yaw) * 13 - this.yawVelocity * 3.4) * seconds
      this.pitchVelocity += ((restPitch + this.lean.y * 0.3 - this.pitch) * 16 - this.pitchVelocity * 5) * seconds
      this.yaw += this.yawVelocity * seconds
      this.pitch += this.pitchVelocity * seconds
    }
    this.root.rotation.set(this.pitch, this.yaw, 0)
  }

  /** Lets a thrown piece fly, and pulls it back home unless the emblem leaves. */
  private settle(item: Piece, seconds: number) {
    const together = this.state !== 'leaving'
    if (together) {
      item.velocity.addScaledVector(item.offset, -95 * seconds)
      item.twistVelocity += -item.twist * 80 * seconds
    }
    item.velocity.multiplyScalar(Math.exp(-seconds * (together ? 7.5 : 1.5)))
    item.offset.addScaledVector(item.velocity, seconds)
    item.twistVelocity *= Math.exp(-seconds * (together ? 6.5 : 1))
    item.twist += item.twistVelocity * seconds
  }
}
