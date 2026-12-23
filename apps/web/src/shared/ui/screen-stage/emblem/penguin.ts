import { CapsuleGeometry, SphereGeometry, TorusGeometry, Vector3 } from 'three'
import { at, blink, blob, ease, joint, Part, piece, type EmblemModel } from './shapes'

const gravity = 13
const hopSpeed = 3.6
const wavingArm = 1
const headHeight = 0.52

/**
 * The penguin of Linux, from a few round shapes and a scarf. It naps while the machine is off and opens an eye for the
 * pointer. Awake it waddles, follows the pointer with its head, waves when the pointer is on it, spreads its flippers
 * when it is spun and hops on a click.
 */
export const penguin = (): EmblemModel => {
  const eyes = [-1, 1].map(side =>
    joint(
      side * 0.22,
      0.06,
      0.66,
      new Part(blob(0.092, 0.118, 0.055), 'ink'),
      at(new Part(new SphereGeometry(0.032, 16, 12), 'eye'), 0.03, 0.048, 0.044)
    )
  )
  const head = joint(
    0,
    headHeight,
    0,
    new Part(blob(0.71, 0.64, 0.66, 0.04)),
    ...[-1, 1].map(side => at(new Part(blob(0.33, 0.39, 0.32), 'pale'), side * 0.21, -0.05, 0.4)),
    ...eyes,
    at(new Part(blob(0.16, 0.1, 0.2), 'bright'), 0, -0.13, 0.72)
  )
  const trunk = joint(
    0,
    0,
    0,
    at(new Part(blob(0.88, 0.76, 0.8, 0.14)), 0, -0.42, 0),
    at(new Part(blob(0.62, 0.6, 0.5, 0.12), 'pale'), 0, -0.48, 0.41)
  )
  const ring = new TorusGeometry(0.55, 0.15, 24, 72)
  ring.rotateX(Math.PI / 2)
  const end = new CapsuleGeometry(0.15, 0.3, 12, 28)
  end.scale(1, 1, 0.5)
  end.translate(0, -0.2, 0)
  const tail = joint(0.3, 0, 0.66, new Part(end, 'bright'))
  const scarf = joint(0, 0.03, 0.02, new Part(ring, 'bright'), tail)
  const flippers = [-1, 1].map(side => {
    const flipper = blob(0.11, 0.44, 0.24, 0.15)
    flipper.translate(0, -0.36, 0)
    return joint(side * 0.7, -0.08, 0, new Part(flipper))
  })
  const feet = [-1, 1].map(side => at(new Part(blob(0.27, 0.11, 0.36), 'bright'), side * 0.36, -1.08, 0.34))

  let height = 0
  let speed = 0
  let squash = 0
  let squashSpeed = 0
  let swing = 0
  const open = [0, 0]
  const reach = [0, 0]

  return {
    pieces: [piece(new Vector3(), new Vector3(0, 0, 1), trunk, head, scarf, ...flippers, ...feet)],
    restless: true,
    unlit: true,
    poke: () => {
      speed = hopSpeed
      squashSpeed -= 2.2
    },
    animate: ({ time, seconds, wake, look, near, spin }, whole) => {
      speed -= gravity * seconds
      height += speed * seconds
      if (height <= 0) {
        if (speed < -1) squashSpeed += speed * -0.9
        height = 0
        speed = 0
      }
      squashSpeed += (-squash * 170 - squashSpeed * 11) * seconds
      squash += squashSpeed * seconds
      const air = Math.min(1, height * 3)
      const step = time * 3.1
      const waddle = wake * (1 - air) * (1 - near * 0.7)
      const breath = Math.sin(time * (wake > 0.5 ? 1.9 : 1.3))

      whole.position.y = height + Math.abs(Math.sin(step)) * 0.035 * waddle
      whole.scale.set(1 + squash * 0.5, 1 - squash, 1 + squash * 0.5)
      whole.rotation.z = Math.sin(step) * 0.055 * waddle
      trunk.scale.set(1 + breath * 0.012, 1 + breath * 0.008, 1 + breath * 0.018)

      // Asleep its head sinks into the scarf.
      const nap = 1 - wake
      head.position.y = headHeight + breath * 0.012 - nap * 0.05
      head.rotation.set(
        nap * 0.22 * (1 - near * 0.6) + look.y * 0.22 - air * 0.15,
        look.x * 0.5,
        nap * 0.13 - Math.sin(step) * 0.04 * waddle + Math.sin(time * 0.7) * 0.05 * wake
      )
      eyes.forEach((eye, index) => {
        // Napping, only one eye looks who is there.
        const goal = Math.max(wake * blink(time), index === 0 ? 0 : near * 0.7, 0.14)
        open[index] += (goal - open[index]) * ease(seconds, 0.05)
        eye.scale.y = open[index]
        eye.children[1].visible = open[index] > 0.4
      })

      swing += (Math.max(-0.9, Math.min(0.9, spin * -0.09)) - swing) * ease(seconds, 0.14)
      tail.rotation.set(-0.5 - air * 0.7, 0.35, 0.12 + swing + Math.sin(time * 1.7) * 0.05 * wake)

      const spread = Math.min(1.5, Math.abs(spin) * 0.16)
      flippers.forEach((flipper, index) => {
        const waves = index === wavingArm ? near * wake : 0
        const goal = Math.max(0.22 + breath * 0.03, spread, waves * 2.05, air * 1.7)
        reach[index] += (goal - reach[index]) * ease(seconds, 0.09)
        const flap = Math.sin(time * 26) * 0.4 * air + Math.sin(time * 10) * 0.24 * waves
        const stride = Math.sin(step + index * Math.PI) * 0.16 * waddle
        flipper.rotation.set(stride, 0, (index ? 1 : -1) * (reach[index] + flap))
      })
      feet.forEach((foot, index) => {
        const lift = Math.max(0, Math.sin(step + index * Math.PI))
        foot.position.y = -1.08 + lift * 0.07 * waddle - air * 0.06
        foot.rotation.x = -lift * 0.25 * waddle + air * 0.6
      })
    }
  }
}
