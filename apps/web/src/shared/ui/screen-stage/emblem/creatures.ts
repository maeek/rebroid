import { CapsuleGeometry, LatheGeometry, SphereGeometry, Vector2, Vector3, type Object3D } from 'three'
import {
  at,
  blink,
  blob,
  curveThrough,
  ease,
  joint,
  Part,
  piece,
  softTube,
  type EmblemModel,
  type Pose
} from './shapes'

/** Eyes that open once the machine wakes, and blink. */
const blinking = (eyes: Object3D[]) => {
  let open = 1
  return ({ time, seconds, wake }: Pose) => {
    open += ((wake > 0.05 ? blink(time) : 0.12) - open) * ease(seconds, 0.05)
    for (const eye of eyes) eye.scale.y = open
  }
}

/** The Android head: a dome, two antennas and two eyes. */
export const android = (): EmblemModel => {
  const lift = -0.5
  const profile = Array.from({ length: 25 }, (_value, index) => {
    const angle = (Math.PI / 2) * (1 - index / 24)
    return new Vector2(Math.cos(angle) * 1.2, Math.sin(angle) * 1.2)
  })
  profile.push(new Vector2(1.19, -0.05), new Vector2(1.14, -0.09), new Vector2(0, -0.09))
  const dome = piece(new Vector3(0, lift, 0), new Vector3(0, -1, 0.2), new Part(new LatheGeometry(profile, 72)))
  const antennas = [-1, 1].map(side => {
    const lean = new Vector3(side * Math.sin(0.56), Math.cos(0.56), 0)
    const geometry = new CapsuleGeometry(0.062, 0.42, 8, 18)
    geometry.rotateZ(-side * 0.56)
    const home = lean.clone().multiplyScalar(1.38)
    home.y += lift
    return piece(home, lean, new Part(geometry))
  })
  const eyes = [-1, 1].map(() => new Part(new SphereGeometry(0.1, 24, 16), 'eye'))
  const sockets = eyes.map((eye, index) => {
    const side = index ? 1 : -1
    const place = new Vector3(side * 0.42, 0.52, 0)
    place.z = Math.sqrt(1.2 ** 2 - place.x ** 2 - place.y ** 2) * 0.985
    place.y += lift
    return piece(place, new Vector3(side * 0.4, 0.2, 1), eye)
  })
  return { pieces: [antennas[0], antennas[1], dome, ...sockets], animate: blinking(eyes) }
}

/** The horned ball of FreeBSD, with the eyes of the Android head. */
export const daemon = (): EmblemModel => {
  const middle = new Vector3(0, -0.2, 0)
  const horns = [-1, 1].map(side => {
    const curve = curveThrough([
      [0, -0.2],
      [side * 0.2, 0.1],
      [side * 0.33, 0.42],
      [side * 0.26, 0.78]
    ])
    const horn = softTube(curve, along => 0.27 * (1 - along) ** 0.75 + 0.012, { segments: 48, sides: 28 })
    return piece(new Vector3(side * 0.6, 0.5, 0), new Vector3(side, 1, 0), new Part(horn, 'bright'))
  })
  const eyes = [-1, 1].map(() => new Part(new SphereGeometry(0.115, 24, 16), 'eye'))
  const sockets = eyes.map((eye, index) => {
    const side = index ? 1 : -1
    const place = new Vector3(side * 0.34, 0.16, 0)
    place.z = Math.sqrt(1 - place.x ** 2 - place.y ** 2) * 0.98
    return piece(place.add(middle), new Vector3(side * 0.4, 0.2, 1), eye)
  })
  const ball = piece(middle, new Vector3(0, -1, 0.2), new Part(new SphereGeometry(1, 72, 48)))
  return { pieces: [horns[0], horns[1], ball, ...sockets], animate: blinking(eyes) }
}

/** The chameleon of openSUSE: a head, a back and a curled tail. It flashes on a click. */
export const chameleon = (): EmblemModel => {
  const curl = Array.from({ length: 20 }, (_value, index) => {
    const angle = Math.PI * 0.62 + (index / 19) * Math.PI * 2.7
    const radius = 0.44 * (1 - index / 25)
    return [-0.76 + Math.cos(angle) * radius, -0.46 + Math.sin(angle) * radius] as const
  })
  const spine = curveThrough([[0.66, 0.16], [0.36, 0.2], [0.02, 0.2], [-0.36, 0.14], [-0.74, 0], ...curl])
  const thickness = (along: number) => {
    const chest = Math.sqrt(1 - Math.max(0, 1 - along / 0.13) ** 2)
    const belly = 0.36 * Math.exp(-(((along - 0.14) / 0.14) ** 2))
    return (belly + 0.17 * (1 - along) ** 0.7) * chest + 0.045
  }
  const pupils = [-1, 1].map(side => at(new Part(blob(0.07, 0.07, 0.035), 'ink'), 0, 0, side * 0.17))
  const eyes = pupils.map((pupil, index) =>
    joint(0.12, 0.09, (index ? 1 : -1) * 0.24, new Part(new SphereGeometry(0.18, 32, 24), 'pale'), pupil)
  )
  const crest = blob(0.32, 0.24, 0.12)
  crest.rotateZ(0.5)
  const head = joint(0.78, 0.3, 0, new Part(blob(0.46, 0.31, 0.32)), at(new Part(crest), -0.18, 0.2, 0), ...eyes)
  const legs = [0.36, -0.36].flatMap(x =>
    [-1, 1].map(side => {
      const leg = new CapsuleGeometry(0.1, 0.4, 8, 20)
      return at(new Part(leg), x, -0.32, side * 0.2)
    })
  )
  const trunk = new Part(softTube(spine, thickness, { segments: 180, sides: 28 }))
  trunk.scale.z = 0.8
  const animal = piece(new Vector3(0, 0.12, 0), new Vector3(0, 1, 0.3), trunk, head, ...legs)
  const blinks = blinking(pupils)
  let flash = 0
  return {
    pieces: [animal],
    unlit: true,
    poke: () => {
      flash = 1
      animal.velocity.y += 2.4
      animal.twistVelocity += 2.5
    },
    animate: pose => {
      blinks(pose)
      flash *= Math.exp(-pose.seconds / 0.7)
      animal.glow = flash * 2.4
      // Each eye wanders on its own, as those of a chameleon do.
      eyes.forEach((eye, index) => {
        const wander = Math.sin(pose.time * 0.9 + index * 2.4) * 0.35 * pose.wake
        eye.rotation.set(wander * 0.4, (index ? 1 : -1) * pose.look.x * 0.6 + wander, 0)
      })
      head.rotation.z = -pose.look.y * 0.18 + Math.sin(pose.time * 0.8) * 0.05 * pose.wake
    }
  }
}
