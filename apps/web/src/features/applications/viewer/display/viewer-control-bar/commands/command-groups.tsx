'use client'

import type { ReactNode } from 'react'
import {
  IconAdjustmentsHorizontal,
  IconChevronUp,
  IconHome,
  IconApps,
  IconLoader2,
  IconArrowLeft,
  IconPower,
  IconRotateClockwise2,
  IconVolume,
  IconVolume2,
  IconVolumeOff
} from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { IconButtonTooltip } from '@/features/applications/viewer/display/viewer-control-bar/controls/icon-button-tooltip'
import type {
  ControlCommandState,
  ControlIconRenderer,
  IconControl,
  SendControl
} from '@/features/applications/viewer/display/viewer-control-bar/types'

export const navigationControls: IconControl[] = [
  {
    command: 'back',
    icon: <IconArrowLeft className='size-4' />
  },
  {
    command: 'home',
    icon: <IconHome className='size-4' />
  },
  {
    command: 'recents',
    icon: <IconApps className='size-4' />
  }
]

export const panelControls: IconControl[] = [
  { command: 'expand-settings', icon: <IconAdjustmentsHorizontal aria-hidden /> },
  { command: 'collapse-panels', icon: <IconChevronUp aria-hidden /> }
]

export const volumeControls: IconControl[] = [
  {
    command: 'volume-down',
    icon: <IconVolume2 className='size-4' />
  },
  {
    command: 'mute',
    icon: <IconVolumeOff className='size-4' />
  },
  {
    command: 'volume-up',
    icon: <IconVolume className='size-4' />
  }
]

export const displayControls: IconControl[] = [
  {
    command: 'rotate',
    icon: <IconRotateClockwise2 className='size-4' />
  },
  {
    command: 'wake',
    icon: <IconPower className='size-4' />
  }
]

export const IconCommandGroup = ({
  buttonClassName = 'size-8',
  buttonVariant = 'ghost',
  className,
  controls,
  commandDisabled,
  isCommandPending,
  controlIcon,
  sendControl
}: {
  buttonClassName?: string
  buttonVariant?: 'ghost' | 'secondary'
  className: string
  controls: IconControl[]
  commandDisabled: ControlCommandState
  isCommandPending: ControlCommandState
  controlIcon: ControlIconRenderer
  sendControl: SendControl
}) => {
  const t = useTranslations('viewer.controls.commands')
  return (
    <div className={className}>
      {controls.map(({ command, icon }) => (
        <IconButtonTooltip
          key={command}
          label={t(command)}
        >
          <Button
            size='icon-md'
            variant={buttonVariant}
            disabled={commandDisabled(command)}
            aria-busy={isCommandPending(command) || undefined}
            onClick={() => sendControl(command)}
            aria-label={t(command)}
            className={buttonClassName}
          >
            {controlIcon(command, icon)}
          </Button>
        </IconButtonTooltip>
      ))}
    </div>
  )
}

export const renderControlIcon = (pending: boolean, icon: ReactNode) => (
  <span
    aria-hidden='true'
    className='relative inline-flex size-4 shrink-0 items-center justify-center'
  >
    {icon}
    {pending ? (
      <span className='absolute -right-1 -bottom-1 grid size-3 place-items-center rounded-full bg-surface-editor text-primary'>
        <IconLoader2 className='!size-2.5 motion-safe:animate-spin' />
      </span>
    ) : null}
  </span>
)
