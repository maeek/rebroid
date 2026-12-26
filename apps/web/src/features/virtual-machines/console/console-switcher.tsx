'use client'

import { useLayoutEffect, useRef } from 'react'
import { Tabs } from '@base-ui/react/tabs'
import { IconAppWindow, IconDeviceDesktop, IconScreenShare, IconTerminal2, type Icon } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import type { ConsoleChoice } from '@/shared/ui/console-player/console-preferences'
import type { MachineConnection } from '@rebroid/core/virtual-machines/connections'

export const linkChoice = ({ id }: Pick<MachineConnection, 'id'>): ConsoleChoice => `link:${id}`

/** RDP has no Windows logo: any guest can offer it, and the logo is the Windows key in its toolbar. */
const protocolIcons: Record<MachineConnection['protocol'], Icon> = {
  rdp: IconAppWindow,
  vnc: IconScreenShare,
  ssh: IconTerminal2
}

/** A hairline between two tabs, gone beside the selected one and the one under the pointer. */
const separatorClassName =
  'before:absolute before:inset-y-2 before:-left-px before:w-px before:bg-surface-border first:before:hidden hover:before:opacity-0 aria-selected:before:opacity-0 [:hover+&]:before:opacity-0 [[aria-selected=true]+&]:before:opacity-0'

/** Scrolls the strip alone: `scrollIntoView` would move the page too. */
const revealSelected = (strip: HTMLElement) => {
  const selected = strip.querySelector<HTMLElement>('[aria-selected="true"]')
  if (!selected) return
  const start = selected.offsetLeft
  const end = start + selected.offsetWidth
  if (start < strip.scrollLeft) strip.scrollLeft = start
  else if (end > strip.scrollLeft + strip.clientWidth) strip.scrollLeft = end - strip.clientWidth
}

/**
 * The machine's own console, RDP and the connections linked to it, as the tabs of a browser: they shrink to share the
 * room, then scroll. An arrow key only moves between them, because opening one ends the session of another.
 */
export const ConsoleSwitcher = ({
  value,
  offersRemoteDesktop,
  connections,
  onValueChange
}: {
  value: ConsoleChoice
  offersRemoteDesktop: boolean
  connections: readonly MachineConnection[]
  onValueChange: (choice: ConsoleChoice) => void
}) => {
  const t = useTranslations('virtualMachines.console.remote')
  const list = useRef<HTMLDivElement>(null)
  const options: { value: ConsoleChoice; label: string; icon: Icon }[] = [
    { value: 'vnc', label: t('console'), icon: IconDeviceDesktop },
    ...(offersRemoteDesktop ? [{ value: 'rdp' as const, label: t('rdp'), icon: protocolIcons.rdp }] : []),
    ...connections.map(connection => ({
      value: linkChoice(connection),
      label: connection.name,
      icon: protocolIcons[connection.protocol] ?? IconScreenShare
    }))
  ]

  // The strip gets its final width only after the rest of the toolbar is there, and a new one with the window.
  useLayoutEffect(() => {
    const strip = list.current
    if (!strip) return
    revealSelected(strip)
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => revealSelected(strip))
    observer.observe(strip)
    return () => observer.disconnect()
  }, [value, options.length])

  return (
    <Tabs.Root
      value={value}
      onValueChange={(next: ConsoleChoice) => onValueChange(next)}
      className='min-w-0'
    >
      <Tabs.List
        ref={list}
        aria-label={t('choose')}
        className='scrollbar-none relative flex min-w-0 gap-0.5 overflow-x-auto'
      >
        {options.map(({ value: option, label, icon: Glyph }) => (
          <Tabs.Tab
            key={option}
            value={option}
            title={label}
            className={cn(
              'relative inline-flex h-8 max-w-52 min-w-24 cursor-pointer items-center gap-2 rounded-control px-3 text-sm font-medium whitespace-nowrap text-foreground-muted transition-colors duration-150 ease-out touch:h-11 max-lg:max-w-none max-lg:flex-1',
              'hover:bg-foreground/5 hover:text-foreground aria-selected:bg-control aria-selected:text-foreground forced-colors:aria-selected:underline',
              'outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid',
              separatorClassName
            )}
          >
            <Glyph
              aria-hidden
              className='size-4 shrink-0'
            />
            <span className='truncate'>{label}</span>
          </Tabs.Tab>
        ))}
      </Tabs.List>
    </Tabs.Root>
  )
}
