'use client'

import { IconTerminal2 } from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { StatusDot, type StatusDotTone } from '@/components/ui/status-dot'
import { consoleCapabilities, type ConsoleCapability } from './console-capabilities'
import type { VirtualMachineConsoleInfo } from '@/shared/contracts/virtual-machines'

/** Green is working, amber a limitation, grey off or idle. */
export const capabilityTone = (capability: ConsoleCapability): StatusDotTone => {
  if (capability.reason) return 'warning'
  if (capability.key === 'vnc') return capability.state === 'on' ? 'success' : 'warning'
  if (capability.state === 'on') return 'success'
  return capability.state === 'unavailable' ? 'warning' : 'neutral'
}

/**
 * What the console can do, in one compact row: Open console first, then a dot and a short label per capability. The
 * full name, state and the reason for a limitation show in a popover on hover or tap; the Console page lists them all.
 */
export const ConsoleCapabilityStrip = ({ info, openHref }: { info: VirtualMachineConsoleInfo; openHref?: string }) => {
  const t = useTranslations('virtualMachines.machine.capabilities')
  const tConsole = useTranslations('virtualMachines.admin.machine.console')
  return (
    <div
      role='group'
      aria-label={t('title')}
      className='flex flex-wrap items-center gap-x-1 gap-y-1.5'
    >
      {openHref ? (
        <Button
          asChild
          size='sm'
          className='me-2 max-sm:w-full'
        >
          <Link href={openHref}>
            <IconTerminal2 className='size-4' />
            {tConsole('openConsole')}
          </Link>
        </Button>
      ) : null}
      {consoleCapabilities(info).map(capability => {
        const { key, detail, reason } = capability
        const value = detail ? tConsole(`${detail.group}.${detail.value}` as never) : info.keyboardLayout.toUpperCase()
        const short =
          key === 'keyboard'
            ? t('short.keyboard', { layout: info.keyboardLayout.toUpperCase() })
            : t(`short.${detail?.group}.${detail?.value}` as never)
        return (
          <Popover key={key}>
            <PopoverTrigger
              openOnHover
              delay={150}
              closeDelay={100}
              className='inline-flex min-h-8 items-center gap-2 rounded-control px-2 text-sm hover:bg-control-hover focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:outline-none touch:min-h-11'
            >
              <StatusDot tone={capabilityTone(capability)} />
              {short}
            </PopoverTrigger>
            <PopoverContent
              align='start'
              className='grid w-64 gap-1 p-3 text-sm'
            >
              <span className='font-medium'>{t(`names.${key}`)}</span>
              <span className='text-foreground-muted'>{value}</span>
              {reason ? <span className='text-xs'>{tConsole(`${reason.group}.${reason.value}` as never)}</span> : null}
            </PopoverContent>
          </Popover>
        )
      })}
    </div>
  )
}
