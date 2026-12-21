'use client'

import { useState, type ReactNode } from 'react'
import {
  IconDatabase,
  IconDeviceDesktop,
  IconNetwork,
  IconCpu,
  IconUsb,
  IconKeyboard,
  IconTerminal2,
  IconSettings
} from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { DialogHeader } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle,
  useResponsiveDialogMode
} from '@/components/ui/responsive-dialog'
import { cn } from '@/lib/utils'
import { deviceKinds } from '@/shared/model/virtual-machines/device-kinds'
import { deviceCategories } from '../domain-facts'
import { categories, kindOf, usesFields, type DeviceChoice } from './device-catalog'

const icons = {
  storage: IconDatabase,
  network: IconNetwork,
  display: IconDeviceDesktop,
  host: IconUsb,
  input: IconKeyboard,
  serial: IconTerminal2,
  controllers: IconSettings,
  system: IconCpu
}
const choices: DeviceChoice[] = [...deviceKinds, 'pci', 'mdev']

const Body = ({ children }: { children: ReactNode }) => {
  const mode = useResponsiveDialogMode()
  return <div className={cn('grid gap-4', mode === 'drawer' && 'min-h-0 overflow-y-auto px-5 pb-5')}>{children}</div>
}

/** Picks the kind of device to add. A dialog on desktop and a bottom drawer on phones. */
export const AddDeviceDialog = ({
  allowXml,
  open,
  onOpenChange,
  onPick
}: {
  allowXml: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
  onPick: (kind: DeviceChoice) => void
}) => {
  const t = useTranslations('virtualMachines.machine.devices')
  const hardware = useTranslations('virtualMachines.admin.machine.hardwarePage')
  const [query, setQuery] = useState('')
  const name = (choice: DeviceChoice) => t(`kinds.${choice === 'hostdev' ? 'usb' : choice}` as never)
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={next => {
        setQuery('')
        onOpenChange(next)
      }}
    >
      <ResponsiveDialogContent
        dialogClassName='sm:max-w-2xl'
        drawerClassName='max-h-[88dvh]'
      >
        <Body>
          <DialogHeader>
            <ResponsiveDialogTitle className='pe-8'>{t('addDialog.title')}</ResponsiveDialogTitle>
            <ResponsiveDialogDescription>{t('addDialog.description')}</ResponsiveDialogDescription>
          </DialogHeader>
          <Input
            type='search'
            aria-label={hardware('filter')}
            placeholder={hardware('filter')}
            value={query}
            onChange={event => setQuery(event.target.value)}
          />
          <div className='grid gap-4 max-h-[55dvh] overflow-y-auto pe-1'>
            {deviceCategories.map(category => {
              const Icon = icons[category]
              const group = hardware(`categories.${category}`)
              const matches = choices.filter(
                choice =>
                  (allowXml || usesFields(kindOf(choice))) &&
                  categories[kindOf(choice)] === category &&
                  [name(choice), choice, group].join(' ').toLowerCase().includes(query.trim().toLowerCase())
              )
              if (!matches.length) return null
              return (
                <section
                  key={category}
                  className='grid gap-2'
                >
                  <h3 className='text-xs font-medium text-foreground-muted'>{group}</h3>
                  <ul className='grid gap-2 sm:grid-cols-2'>
                    {matches.map(choice => (
                      <li key={choice}>
                        <button
                          type='button'
                          onClick={() => {
                            setQuery('')
                            onPick(choice)
                          }}
                          className='flex h-full w-full items-center gap-3 rounded-control bg-surface-band px-3 py-3 text-left text-sm font-medium hover:bg-control-hover focus-visible:ring-2 focus-visible:ring-focus-ring'
                        >
                          <Icon
                            aria-hidden='true'
                            className='size-5 shrink-0 text-foreground-muted'
                          />
                          {name(choice)}
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )
            })}
          </div>
        </Body>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}
