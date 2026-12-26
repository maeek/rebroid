import { android, chameleon, daemon } from './creatures'
import { desktop, server, terminal } from './hardware'
import { arch, debian, fedora, redhat, ubuntu, windows } from './marks'
import { penguin } from './penguin'
import { whale } from './whale'
import type { EmblemModel } from './shapes'
import type { MachineGlyphKey } from '@/shared/ui/machine-icon/machine-icon'

const models: Record<MachineGlyphKey, () => EmblemModel> = {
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
  terminal,
  docker: whale
}

/** The model of a machine's icon. As with the glyph, an unknown icon is the desktop. */
export const modelFor = (icon: string) => (Object.hasOwn(models, icon) ? models[icon as MachineGlyphKey] : desktop)()
