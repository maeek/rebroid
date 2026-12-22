'use client'

import { useRef } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { isAt } from '@/shared/navigation/navigation'
import { ExternalDeviceArtwork } from '@/shared/ui/app-icon/external-device-artwork'
import { workflowMachineHref } from '@/shared/ui/automation/workflow-machine'
import { ShortcutItemButton, type ShortcutItemActions } from './shortcut-item-button'
import type { DeviceShortcut } from '@/shared/contracts/workflow-shortcut'

export function DeviceShortcutRow({ shortcut, ...actions }: ShortcutItemActions & { shortcut: DeviceShortcut }) {
  const t = useTranslations('shortcuts.deviceRow')
  const ref = useRef<HTMLButtonElement>(null)
  const router = useRouter()
  const pathname = usePathname()
  const managed = shortcut.target.kind === 'managed'
  const href = workflowMachineHref({ kind: shortcut.target.kind, id: shortcut.target.targetDeviceId })
  const kind = managed ? t('virtualDevice') : t('externalDevice')
  return (
    <li className='min-w-0 py-0.5'>
      <ShortcutItemButton
        {...actions}
        buttonRef={ref}
        href={href}
        artwork={managed ? undefined : <ExternalDeviceArtwork />}
        current={isAt(pathname, href)}
        name={shortcut.name}
        summary={shortcut.name === shortcut.targetName ? kind : t('summary', { kind, target: shortcut.targetName })}
        busy={false}
        revoked={false}
        onRun={() => router.push(href)}
      />
    </li>
  )
}
