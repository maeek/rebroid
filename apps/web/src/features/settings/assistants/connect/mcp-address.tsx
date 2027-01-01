'use client'

import { useSyncExternalStore } from 'react'
import { useTranslations } from 'next-intl'
import { CopyButton } from '@/components/ui/copy-button'
import { Skeleton } from '@/components/ui/skeleton'
import { mcpPath } from '@/shared/contracts/api-token'

/** Where assistants connect. Empty until the browser shows the page, because only it knows the address of the console. */
export const useMcpAddress = () =>
  useSyncExternalStore(
    () => () => undefined,
    () => window.location.origin + mcpPath,
    () => ''
  )

export const McpAddress = ({ address }: { address: string }) => {
  const t = useTranslations('settingsAssistants.connect')
  return address ? (
    <span className='flex min-w-0 flex-wrap items-center gap-x-2'>
      <code className='min-w-0 text-sm [overflow-wrap:anywhere]'>{address}</code>
      <CopyButton
        value={address}
        label={t('copy')}
        aria-label={t('copyAddress')}
      />
    </span>
  ) : (
    <Skeleton className='h-6 w-56' />
  )
}
