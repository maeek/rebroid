'use client'

import type { ReactNode } from 'react'
import { IconDatabase, IconDeviceDesktop, IconNetwork } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { DialogHeader } from '@/components/ui/dialog'
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle,
  useResponsiveDialogMode
} from '@/components/ui/responsive-dialog'
import { cn } from '@/lib/utils'
import type { DeviceKind } from './definition-draft'

const kinds = [
  { kind: 'disk', icon: IconDatabase },
  { kind: 'interface', icon: IconNetwork },
  { kind: 'graphics', icon: IconDeviceDesktop }
] as const satisfies readonly { kind: DeviceKind; icon: unknown }[]

const Body = ({ children }: { children: ReactNode }) => {
  const mode = useResponsiveDialogMode()
  return <div className={cn('grid gap-4', mode === 'drawer' && 'min-h-0 overflow-y-auto px-5 pb-5')}>{children}</div>
}

/** Picks the kind of device to add. A dialog on desktop and a bottom drawer on phones. */
export const AddDeviceDialog = ({
  open,
  onOpenChange,
  onPick
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onPick: (kind: DeviceKind) => void
}) => {
  const t = useTranslations('virtualMachines.machine.devices')
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
    >
      <ResponsiveDialogContent
        dialogClassName='sm:max-w-md'
        drawerClassName='max-h-[88dvh]'
      >
        <Body>
          <DialogHeader>
            <ResponsiveDialogTitle className='pe-8'>{t('addDialog.title')}</ResponsiveDialogTitle>
            <ResponsiveDialogDescription>{t('addDialog.description')}</ResponsiveDialogDescription>
          </DialogHeader>
          <ul className='grid gap-2'>
            {kinds.map(({ kind, icon: Icon }) => (
              <li key={kind}>
                <button
                  type='button'
                  onClick={() => onPick(kind)}
                  className='flex w-full items-center gap-3 rounded-control border border-surface-border/60 px-3 py-3 text-left transition-colors hover:bg-control-hover focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:outline-none'
                >
                  <Icon
                    aria-hidden='true'
                    className='size-5 shrink-0 text-foreground-muted'
                  />
                  <span className='grid min-w-0'>
                    <span className='text-sm font-medium'>{t(`kinds.${kind}`)}</span>
                    <span className='text-xs text-foreground-muted'>{t(`addDialog.${kind}`)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Body>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}
