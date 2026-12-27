'use client'

import { useRef } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { machineShortcutHref } from '@/shared/model/machine-shortcuts'
import { isAt } from '@/shared/navigation/navigation'
import { MachineShortcutIcon } from './machine-shortcut-icon'
import { ShortcutItemButton, type ShortcutItemActions } from './shortcut-item-button'
import type { MachineShortcut } from '@/shared/contracts/workflow-shortcut'

export function MachineShortcutRow({ shortcut, ...actions }: ShortcutItemActions & { shortcut: MachineShortcut }) {
  const t = useTranslations('shortcuts')
  const ref = useRef<HTMLButtonElement>(null)
  const router = useRouter()
  const pathname = usePathname()
  const { name, target, targetName, picture, unavailable } = shortcut
  const href = machineShortcutHref(target)
  const summary = [
    t(`kind.${target.kind}`),
    ...(name === targetName ? [] : [targetName]),
    ...(unavailable ? [t('machineRow.unavailable')] : [])
  ].join(' · ')
  return (
    <li className='min-w-0 py-0.5'>
      <ShortcutItemButton
        {...actions}
        buttonRef={ref}
        href={href}
        artwork={
          <span className={unavailable && 'opacity-50'}>
            <MachineShortcutIcon
              kind={target.kind}
              name={targetName}
              picture={picture}
            />
          </span>
        }
        current={isAt(pathname, href)}
        name={name}
        summary={summary}
        busy={false}
        revoked={false}
        onRun={() => router.push(href)}
      />
    </li>
  )
}
