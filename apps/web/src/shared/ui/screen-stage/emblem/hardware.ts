import { SphereGeometry, Vector3 } from 'three'
import { at, bar, blink, box, ease, joint, Part, piece, type EmblemModel } from './shapes'

/** Three units of a rack, each with a light that flickers as it works. */
export const server = (): EmblemModel => {
  const lights: Part[] = []
  const pieces = [0.74, 0, -0.74].map(y => {
    const light = at(new Part(new SphereGeometry(0.085, 24, 16), 'eye'), -0.8, 0, 0.53)
    lights.push(light)
    return piece(
      new Vector3(0, y, 0),
      new Vector3(0, y, 1),
      new Part(box(2.3, 0.62, 1.1, 0.2)),
      light,
      at(new Part(box(0.72, 0.1, 0.08, 0.038), 'ink'), 0.52, 0, 0.54)
    )
  })
  return {
    pieces,
    animate: ({ time, wake, near }) => {
      lights.forEach((light, index) => {
        const beat = Math.sin(time * (3 + near * 8 + index * 1.7) + index * 2.1)
        light.scale.setScalar(0.6 + 0.4 * wake * Number(beat > -0.3))
      })
    }
  }
}

/** A monitor whose eyes follow the pointer. */
export const desktop = (): EmblemModel => {
  const eyes = [-1, 1].map(side => at(new Part(new SphereGeometry(0.13, 24, 16), 'eye'), side * 0.36, 0, 0))
  const face = joint(0, 0, 0.17, ...eyes)
  const screen = piece(
    new Vector3(0, 0.27, 0),
    new Vector3(0, 0.6, 1),
    new Part(box(2.4, 1.7, 0.36, 0.17)),
    at(new Part(box(2.06, 1.36, 0.08, 0.038), 'ink'), 0, 0, 0.16),
    face
  )
  const neck = piece(new Vector3(0, -0.78, -0.04), new Vector3(0.6, -0.4, -0.4), new Part(box(0.42, 0.62, 0.2, 0.09)))
  const foot = piece(new Vector3(0, -1.1, 0.02), new Vector3(0, -1, 0.2), new Part(box(1.26, 0.17, 0.72, 0.08)))
  let open = 0
  return {
    pieces: [screen, neck, foot],
    animate: ({ time, seconds, wake, look }) => {
      open += (Math.max(0.12, wake * blink(time)) - open) * ease(seconds, 0.05)
      face.position.x = look.x * 0.34
      face.position.y = 0.04 - look.y * 0.2
      for (const eye of eyes) eye.scale.y = open
    }
  }
}

/** A terminal window with its prompt and a blinking cursor. */
export const terminal = (): EmblemModel => {
  const prompt = bar(
    [
      [-0.72, 0.36],
      [-0.4, 0.06],
      [-0.34, 0],
      [-0.4, -0.06],
      [-0.72, -0.36]
    ],
    0.09
  )
  const cursor = at(new Part(box(0.62, 0.17, 0.14, 0.065), 'eye'), 0.28, -0.32, 0.22)
  return {
    pieces: [
      piece(
        new Vector3(),
        new Vector3(0, 0, -1),
        new Part(box(2.5, 1.9, 0.4, 0.2)),
        at(new Part(box(2.14, 1.54, 0.08, 0.038), 'ink'), 0, 0, 0.18)
      ),
      piece(new Vector3(0, 0, 0.22), new Vector3(-0.3, 0, 1), new Part(prompt, 'bright')),
      piece(new Vector3(), new Vector3(0.3, 0, 1), cursor)
    ],
    animate: ({ time, wake, near }) => {
      cursor.visible = wake < 0.05 || Math.sin(time * (5 + near * 6)) > -0.2
    }
  }
}
