import { createFullscreenProgram } from '@/lib/webgl-program'
import { fieldScale, knownDrawCost, reportDrawCost, timeDraw } from './drawing-power'
import { easeLevel, signalLevels, signalStart, type SignalLevels, type SignalMood } from './signal-mood'
import { signalShaderSource } from './signal-shader'
import type { HeldPicture } from './held-picture'

const uniformNames = [
  'uSize',
  'uCell',
  'uTime',
  'uPhase',
  'uGlyphs',
  'uTear',
  'uAlarm',
  'uBlur',
  'uDim',
  'uPresence',
  'uAccent',
  'uDanger',
  'uPointer',
  'uTrail',
  'uPicture',
  'uPictureRect',
  'uPictureSize',
  'uHasPicture'
] as const
type UniformName = (typeof uniformNames)[number]

const settleSeconds = 0.24
/** Clearing is quicker: a picture that is there should not be waited for. */
const clearSeconds = 0.11
const openSeconds = 0.5
const trailSeconds = 0.22
/** After this long nothing of a picture that sinks into the dark is left to see. */
const sinkSeconds = 1.4
const maxPixelRatio = 2
const maxPixels = 2560
/** The width of a glyph's cell, in CSS pixels. */
const cellWidth = 16
/** The pixels of a field that holds still, which is drawn once for each mood. */
const stillScale = 0.5
const stillRepeats = 2
const sampleCount = 3
/** A draw this slow needs no third look, which would only hold the page up again. */
const hopelessMs = 60
/** Drawing a small canvas mostly measures the way to the graphics card and back. */
const fewestPixels = 40_000

type Tone = [number, number, number]

/** An `H S% L%` token as red, green and blue between 0 and 1. */
export const toneFromToken = (token: string): Tone => {
  const [hue = 0, saturation = 0, lightness = 0] = (token.match(/-?[\d.]+/g) ?? []).map(Number)
  const s = saturation / 100
  const l = lightness / 100
  const channel = (offset: number) => {
    const k = (offset + hue / 30) % 12
    return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))
  }
  return [channel(0), channel(8), channel(4)]
}

/** Draws the signal field and moves it from mood to mood. It runs only while the field is on screen. */
export class SignalRenderer {
  private readonly gl: WebGL2RenderingContext
  private readonly uniforms: Record<UniformName, WebGLUniformLocation | null>
  private readonly release: () => void
  private readonly levels: SignalLevels = { ...signalStart }
  private mood: SignalMood = 'tuning'
  private texture: WebGLTexture | null = null
  private picture: HeldPicture | null = null
  private readonly pointer = { x: 0, y: 0, strength: 0, target: 0 }
  /** Follows the pointer a little behind. */
  private readonly trail = { x: 0, y: 0 }
  /** How far the stage has opened onto the live screen, from 0 to 1. */
  private opened = 0
  /** How long the picture of a machine that is off has been sinking, or null when none is. */
  private sinking: number | null = null
  private phase = 0
  private time = 0
  private frame = 0
  private lastFrameAt = 0
  private visible = true
  private disposed = false
  private still: boolean
  /** How many times a still picture is yet to be drawn again. */
  private repeats = 0
  /** How long the first draws took, until there are enough to tell. */
  private samples: number[] = []

  /** Throws when the browser cannot draw it. */
  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly options: { still: boolean; onOpened: () => void }
  ) {
    const gl = canvas.getContext('webgl2', {
      alpha: true,
      antialias: false,
      depth: false,
      powerPreference: 'low-power'
    })
    if (!gl) throw new Error('WebGL2 is unavailable.')
    this.gl = gl
    this.still = options.still
    const { program, dispose } = createFullscreenProgram(gl, signalShaderSource)
    this.release = dispose
    this.uniforms = Object.fromEntries(
      uniformNames.map(name => [name, gl.getUniformLocation(program, name)])
    ) as Record<UniformName, WebGLUniformLocation | null>
    this.readTones()
  }

  setMood(mood: SignalMood) {
    this.mood = mood
    if (mood !== 'live') this.opened = 0
    this.sinking = mood === 'asleep' && this.picture !== null ? 0 : null
    if (this.still) this.settle()
    else this.wake()
  }

  /** Puts a picture under the glyphs: the last one as it was, or one that arrives and clears from there. */
  setPicture(picture: HeldPicture | null, arrives = false) {
    if (picture === this.picture) return
    const { gl } = this
    if (this.texture) gl.deleteTexture(this.texture)
    this.texture = null
    this.picture = picture
    this.samples = []
    if (picture) {
      this.texture = gl.createTexture()
      gl.bindTexture(gl.TEXTURE_2D, this.texture)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture.image)
      gl.generateMipmap(gl.TEXTURE_2D)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      const { x, y, width, height } = picture.rect
      gl.uniform4f(this.uniforms.uPictureRect, x, y, width, height)
      gl.uniform2f(this.uniforms.uPictureSize, picture.image.width, picture.image.height)
      if (!arrives) Object.assign(this.levels, signalStart)
    }
    gl.uniform1i(this.uniforms.uPicture, 0)
    gl.uniform1f(this.uniforms.uHasPicture, picture ? 1 : 0)
  }

  readTones() {
    const style = getComputedStyle(this.canvas)
    this.gl.uniform3f(this.uniforms.uAccent, ...toneFromToken(style.getPropertyValue('--primary')))
    this.gl.uniform3f(this.uniforms.uDanger, ...toneFromToken(style.getPropertyValue('--danger')))
    this.redraw()
  }

  resize() {
    const { width: boxWidth, height: boxHeight } = this.canvas.getBoundingClientRect()
    const ratio = Math.min(window.devicePixelRatio || 1, maxPixelRatio, maxPixels / Math.max(boxWidth, boxHeight, 1))
    const cost = knownDrawCost(this.kind)
    // Fewer pixels where drawing is slow, and no motion where it is too slow for that.
    const scale = cost === null ? 1 : fieldScale(cost, boxWidth * boxHeight * ratio * ratio)
    this.still = this.options.still || scale === 0
    const width = Math.max(Math.round(boxWidth * ratio * (scale || stillScale)), 1)
    const height = Math.max(Math.round(boxHeight * ratio * (scale || stillScale)), 1)
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width
      this.canvas.height = height
      this.gl.viewport(0, 0, width, height)
    }
    this.gl.uniform2f(this.uniforms.uSize, width, height)
    // Whole pixels, so that every glyph falls on them the same way.
    this.gl.uniform1f(this.uniforms.uCell, Math.max(Math.round((cellWidth * width) / Math.max(boxWidth, 1)), 6))
    if (this.still) {
      this.settle()
      return
    }
    this.draw()
    this.wake()
  }

  /** The glyphs along the pointer's way light up. It is given as fractions of the stage, or null once it left. */
  pointAt(at: { x: number; y: number } | null) {
    if (this.still) return
    this.pointer.target = at ? 1 : 0
    if (at) {
      this.pointer.x = at.x
      this.pointer.y = at.y
      if (this.pointer.strength < 0.01) Object.assign(this.trail, at)
    }
    this.wake()
  }

  setVisible(visible: boolean) {
    this.visible = visible
    if (!visible) return
    if (this.still) this.showStill()
    else this.wake()
  }

  dispose() {
    this.disposed = true
    cancelAnimationFrame(this.frame)
    if (this.texture) this.gl.deleteTexture(this.texture)
    this.release()
  }

  /** Without motion, a mood is its last frame. */
  private settle() {
    if (this.sinking !== null) {
      this.dropPicture()
      return
    }
    Object.assign(this.levels, signalLevels[this.mood])
    this.redraw()
    this.showStill()
    if (this.mood === 'live') this.options.onOpened()
  }

  /** Safari's engine shows a drawing only once the next one is there, so a still picture is drawn again. */
  private showStill() {
    this.repeats = stillRepeats
    if (!this.frame && !this.disposed) this.frame = requestAnimationFrame(this.tick)
  }

  /** The glyphs alone may be quick enough to move where a picture was not. */
  private dropPicture() {
    this.sinking = null
    this.setPicture(null)
    this.resize()
  }

  private redraw() {
    if (!this.disposed && this.canvas.width > 1) this.draw()
  }

  private get kind() {
    return this.texture ? ('picture' as const) : ('glyphs' as const)
  }

  /** Times the first draws of a kind. The fastest one tells: the first ones include compiling the shader. */
  private measure() {
    this.samples.push(timeDraw(this.gl, () => this.draw()))
    const fastest = Math.min(...this.samples)
    if (this.samples.length < 2 || (this.samples.length < sampleCount && fastest < hopelessMs)) return
    reportDrawCost(this.kind, fastest / ((this.canvas.width * this.canvas.height) / 1e6))
    this.resize()
  }

  private wake() {
    if (this.still || this.frame || this.disposed) return
    this.lastFrameAt = performance.now()
    this.frame = requestAnimationFrame(this.tick)
  }

  private readonly tick = (now: number) => {
    this.frame = 0
    if (this.disposed || !this.visible || document.visibilityState !== 'visible') return
    if (this.still) {
      this.draw()
      this.repeats -= 1
      if (this.repeats > 0) this.frame = requestAnimationFrame(this.tick)
      return
    }
    this.advance(Math.max(0, Math.min((now - this.lastFrameAt) / 1000, 0.1)))
    this.lastFrameAt = now
    if (knownDrawCost(this.kind) === null && this.canvas.width * this.canvas.height > fewestPixels) this.measure()
    else this.draw()
    // Fitting the field to its box may have asked for the next frame already.
    if (this.disposed || this.still || this.frame) return
    if (this.mood === 'live' && this.opened >= 1) {
      this.options.onOpened()
      return
    }
    this.frame = requestAnimationFrame(this.tick)
  }

  private advance(seconds: number) {
    const { levels, pointer, trail } = this
    const live = this.mood === 'live'
    const target = signalLevels[this.mood]
    for (const level of Object.keys(target) as (keyof SignalLevels)[]) {
      levels[level] = easeLevel(levels[level], target[level], seconds, live ? clearSeconds : settleSeconds)
    }
    if (live) this.opened = Math.min(1, this.opened + seconds / openSeconds)
    if (this.sinking !== null) {
      this.sinking += seconds
      if (this.sinking >= sinkSeconds) this.dropPicture()
    }
    pointer.strength = easeLevel(pointer.strength, pointer.target, seconds, 0.18)
    trail.x = easeLevel(trail.x, pointer.x, seconds, trailSeconds)
    trail.y = easeLevel(trail.y, pointer.y, seconds, trailSeconds)
    this.time += seconds
    this.phase += seconds * levels.flow
  }

  private draw() {
    const { gl, uniforms, levels, pointer, trail } = this
    gl.uniform1f(uniforms.uTime, this.time)
    gl.uniform1f(uniforms.uPhase, this.phase)
    gl.uniform1f(uniforms.uGlyphs, levels.glyphs)
    gl.uniform1f(uniforms.uTear, levels.tear)
    gl.uniform1f(uniforms.uAlarm, levels.alarm)
    gl.uniform1f(uniforms.uBlur, levels.blur)
    gl.uniform1f(uniforms.uDim, levels.dim)
    // First the picture clears, then the stage gives way to the screen, everywhere at once.
    gl.uniform1f(uniforms.uPresence, Math.min(1, (1 - this.opened) / 0.5))
    gl.uniform3f(uniforms.uPointer, pointer.x, pointer.y, pointer.strength)
    gl.uniform2f(uniforms.uTrail, trail.x, trail.y)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }
}
