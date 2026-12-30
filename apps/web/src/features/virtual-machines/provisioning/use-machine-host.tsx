'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { useFailureText } from '@/hooks/use-failure-text'
import { useStreamed } from '@/hooks/use-streamed'
import { useShellUser } from '@/shared/model/shell-user-context'
import { pagePath } from '@/shared/navigation/path'
import { ResourceLink } from '@/shared/ui/resource-link'
import { useCreationOptions } from './use-creation-options'
import type { PageRead, Streamed } from '@/shared/model/streamed'

export type NewMachineHost = { id: string; name: string; connected: boolean }

export type NewMachineHosts = Streamed<PageRead<readonly NewMachineHost[]>>

const none: readonly NewMachineHost[] = []

/**
 * The agent a machine or template is for, and what it offers: `stored` first, else the first one that is connected.
 * `trouble` takes the place of what needs the options while there are none.
 */
export const useMachineHost = (source: NewMachineHosts | undefined, stored: string | null = null) => {
  const t = useTranslations('virtualMachines.provisioning')
  const router = useRouter()
  const failureText = useFailureText()
  const administrator = useShellUser()?.isPlatformAdmin ?? false
  const { data: read } = useStreamed(source)
  const [hostId, setHostId] = useState(stored)
  const hosts = read?.ok ? read.data : none
  const first = hosts.find(host => host.connected) ?? hosts.at(0)
  // Kept from then on, so that an agent that connects later does not start the form over.
  if (hostId === null && first) setHostId(first.id)
  const query = useCreationOptions(hostId)

  const trouble = () => {
    if (query.isError)
      return (
        <Notice
          tone='warning'
          title={t('loadFailed')}
          description={failureText.message(query.error)}
          retry={{ onRetry: () => void query.refetch() }}
        />
      )
    if (hostId !== null || !read) return null
    if (read.ok)
      return (
        <Notice
          tone='warning'
          title={t('noHosts')}
          actions={
            administrator ? <ResourceLink href={pagePath('/admin/hosts')}>{t('openAgents')}</ResourceLink> : undefined
          }
        />
      )
    return (
      <Notice
        tone='warning'
        title={t('hostsFailed')}
        requestId={read.failure.requestId}
        retry={{ onRetry: () => router.refresh() }}
      />
    )
  }
  return { hosts, hostId, setHostId, options: query.data, trouble: trouble() }
}
