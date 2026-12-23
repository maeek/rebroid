import { isMachineIconKey, type MachineIconKey } from '@rebroid/core/machines/icons'
import { android, chameleon, daemon } from './creatures'
import { desktop, server, terminal } from './hardware'
import { arch, debian, fedora, redhat, ubuntu, windows } from './marks'
import { penguin } from './penguin'
import type { EmblemModel } from './shapes'

const models: Record<MachineIconKey, () => EmblemModel> = {
  linux: penguin,
  ubuntu,
  debian,
  fedora,
  redhat,
  arch,
  opensuse: chameleon,
  windows,
  freebsd: daemon,
  android,
  server,
  desktop,
  terminal
}

/** The model of a machine's icon. As with the glyph, an unknown icon is the desktop. */
export const modelFor = (icon: string) => (isMachineIconKey(icon) ? models[icon] : desktop)()
