import { SphereGeometry, Vector3 } from 'three'
import { at, bar, blink, blob, box, ease, joint, Part, piece, reshape, type EmblemModel } from './shapes'

const boxSize = 0.36
const boxStep = 0.42
const deck = 0.2
/** The containers on its back, from the front of the lowest row: how far back and how high each stands. */
const cargo = [
  [0, 0],
  [1, 0],
  [2, 0],
  [3, 0],
  [1, 1],
  [2, 1],
  [2, 2]
] as const
const hopSpeed = 2.6
const gravity = 12

/** One container: a box with ribs on both long sides. */
const container = (tone: 'bright' | 'pale') => {
  const ribs = [-1, 1].flatMap(side =>
    [-0.09, 0, 0.09].map(x =>
      at(new Part(box(0.035, boxSize * 0.62, 0.03, 0.012), tone === 'pale' ? 'bright' : 'pale'), x, 0, side * 0.27)
    )
  )
  return [new Part(box(boxSize, boxSize, 0.54, 0.055), tone), ...ribs]
}

/**
 * The whale of Docker with containers on its back. It rides the swell while the machine is awake, follows the pointer
 * with its eyes and spouts when the pointer is on it. A click makes the containers hop, the top ones last.
 */
export const whale = (): EmblemModel => {
  // Flat on top, where the containers stand, and drawn out to the tail.
  const hull = reshape(new SphereGeometry(1, 72, 48), point => {
    const back = Math.max(0, point.x)
    const y = point.y > 0 ? point.y * 0.42 : point.y * 0.74
    point.set(point.x * 1.12 + back * 0.12, y + back ** 2 * 0.16, point.z * 0.62 * (1 - back * 0.45))
  })
  const belly = blob(0.88, 0.5, 0.52)
  const eyes = [-1, 1].map(side =>
    joint(
      -0.7,
      -0.06,
      side * 0.475,
      new Part(blob(0.085, 0.095, 0.05), 'eye'),
      at(new Part(blob(0.045, 0.055, 0.03), 'ink'), -0.012, 0, side * 0.034)
    )
  )
  const fins = [-1, 1].map(side => {
    const fin = blob(0.24, 0.07, 0.15)
    fin.translate(0.1, 0, side * 0.12)
    return joint(-0.18, -0.36, side * 0.52, new Part(fin))
  })
  const flukes = [-1, 1].map(side => {
    const fluke = blob(0.17, 0.06, 0.3)
    fluke.rotateY(side * 0.5)
    return at(new Part(fluke, 'bright'), 0.2, 0.36, side * 0.2)
  })
  const stem = bar(
    [
      [-0.12, -0.12],
      [0.06, 0.04],
      [0.17, 0.32]
    ],
    0.13
  )
  const tail = joint(1.06, 0.12, 0, new Part(stem), ...flukes)
  const drops = [-1, 0, 1].map(side => {
    const drop = at(new Part(new SphereGeometry(0.055, 16, 12), 'eye'), -0.82, 0.3, 0)
    drop.userData.side = side
    return drop
  })
  const body = piece(
    new Vector3(0, -0.42, 0),
    new Vector3(0, -1, 0.3),
    new Part(hull),
    at(new Part(belly, 'pale'), -0.12, -0.31, 0),
    tail,
    ...eyes,
    ...fins,
    ...drops
  )
  const boxes = cargo.map(([, row], index) => ({
    height: 0,
    speed: 0,
    wait: 0,
    row,
    load: joint(0, 0, 0, ...container(index % 3 === 1 ? 'pale' : 'bright'))
  }))
  const pieces = boxes.map(({ load, row }, index) =>
    piece(
      new Vector3(-0.42 + cargo[index][0] * boxStep, -0.42 + deck + boxSize / 2 + 0.2 + row * (boxSize + 0.03), 0),
      new Vector3(cargo[index][0] - 1.5, 1 + row, 0.6),
      load
    )
  )
  let open = 0
  return {
    pieces: [body, ...pieces],
    poke: () => {
      for (const item of boxes) item.wait = item.row * 0.09 + 0.001
      body.velocity.y -= 1.6
    },
    animate: ({ time, seconds, wake, look, near }, whole) => {
      const swell = Math.sin(time * 1.5)
      whole.position.y = 0.05 + swell * 0.05 * wake
      whole.rotation.z = Math.sin(time * 1.5 - 0.9) * 0.05 * wake
      tail.rotation.z = (Math.sin(time * 2.2) * 0.16 + near * Math.sin(time * 7) * 0.12) * wake
      fins.forEach((fin, index) => {
        fin.rotation.x = (index ? 1 : -1) * (0.35 + Math.sin(time * 2.2) * 0.22 * wake)
      })
      open += (Math.max(0.12, wake * blink(time)) - open) * ease(seconds, 0.05)
      for (const eye of eyes) {
        eye.scale.y = open
        eye.children[1].position.x = -0.012 + look.x * 0.03
        eye.children[1].position.y = -look.y * 0.03
      }
      drops.forEach((drop, index) => {
        const along = (time * 1.1 + index / 3) % 1
        const height = Math.sin(along * Math.PI) * 0.5
        const strength = near * wake
        drop.position.set(-0.82 + drop.userData.side * along * 0.26, 0.28 + height * strength, 0)
        drop.scale.setScalar(Math.max(0.001, strength * (1 - along * 0.6)))
      })
      for (const item of boxes) {
        if (item.wait > 0) {
          item.wait -= seconds
          if (item.wait <= 0) item.speed = hopSpeed * (1 + item.row * 0.22)
        }
        item.speed -= gravity * seconds
        item.height += item.speed * seconds
        if (item.height <= 0) {
          item.height = 0
          item.speed = item.speed < -1.2 ? item.speed * -0.28 : 0
        }
        item.load.position.y = item.height
        item.load.rotation.z = item.height * 0.3 * (item.row % 2 ? 1 : -1)
      }
    }
  }
}
