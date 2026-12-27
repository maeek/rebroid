import { IconDeviceMobileShare } from '@tabler/icons-react'
import { AppIcon } from '@/shared/ui/app-icon/app-icon'
import { ExternalDeviceArtwork } from '@/shared/ui/app-icon/external-device-artwork'
import { MachineIconTile } from '@/shared/ui/machine-icon/machine-icon'
import { WorkspaceIconTile } from '@/shared/ui/workspace-icon/workspace-icon'
import type { MachinePicture, MachineShortcutKind } from '@/shared/contracts/workflow-shortcut'

/** The icon that the machine has everywhere else, at the size of a list row. */
export function MachineShortcutIcon({
  kind,
  name,
  picture = {}
}: {
  kind: MachineShortcutKind
  /** The name of the machine, which its colour comes from. */
  name: string
  picture?: MachinePicture
}) {
  const { icon, imageId = '', color } = picture
  switch (kind) {
    case 'managed':
      return (
        <AppIcon
          appName={name}
          icon={icon}
          className='size-6 text-3xs'
        />
      )
    case 'external':
      // The handset alone is a dark shape at this size, so it has the mark of its kind, as in Recent.
      return (
        <span className='relative inline-flex'>
          <ExternalDeviceArtwork />
          <span className='absolute -end-1 -bottom-1 flex size-3.5 items-center justify-center rounded-full bg-background text-foreground-muted'>
            <IconDeviceMobileShare
              aria-hidden
              className='size-3'
            />
          </span>
        </span>
      )
    case 'container-workspace':
      return (
        <WorkspaceIconTile
          imageId={imageId}
          name={name}
          color={color}
          compact
        />
      )
    case 'virtual-machine':
    case 'remote-desktop':
      return (
        <MachineIconTile
          icon={icon}
          name={name}
          color={color}
          compact
        />
      )
  }
}
