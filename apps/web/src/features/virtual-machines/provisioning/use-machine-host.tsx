'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { useFailureText } from '@/hooks/use-failure-text'
import { useStreamed } from '@/hooks/use-streamed'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { useShellUser } from '@/shared/model/shell-user-context'
import { pagePath, withHash } from '@/shared/navigation/path'
import { ResourceLink } from '@/shared/ui/resource-link'
import { useCreationOptions } from './use-creation-options'
import type { PageRead, Streamed } from '@/shared/model/streamed'

export type NewMachineHost = { id: string; name: string; connected: boolean }

export type NewMachineHosts = Streamed<PageRead<readonly NewMachineHost[]>>

const none: readonly NewMachineHost[] = []

const NoHostsNotice = () => {
  const t = useTranslations('virtualMachines.provisioning')
  const administrator = useShellUser()?.isPlatformAdmin ?? false
  const hasAgents = useFeatureFlags().isFeatureEnabled('feature.agents')
  const link = hasAgents ? (
    <ResourceLink href={pagePath('/admin/hosts')}>{t('openAgents')}</ResourceLink>
  ) : (
    <ResourceLink href={withHash(pagePath('/admin/system/features'), 'feature.agents')}>
      {t('openFeatures')}
    </ResourceLink>
  )
  return (
    <Notice
      tone='warning'
      title={t(hasAgents ? 'noHosts' : 'agentsOff')}
      actions={administrator ? link : undefined}
    />
  )
}

/**
 * The agent a machine or template is for: `stored` first, else the first one that is connected. `trouble` says why there
 * is none to choose.
 */
export const useChosenHost = (source: NewMachineHosts | undefined, stored: string | null = null) => {
  const t = useTranslations('virtualMachines.provisioning')
  const router = useRouter()
  const { data: read } = useStreamed(source)
  const [hostId, setHostId] = useState(stored)
  const hosts = read?.ok ? read.data : none
  const first = hosts.find(host => host.connected) ?? hosts.at(0)
  // Kept from then on, so that an agent that connects later does not start the form over.
  if (hostId === null && first) setHostId(first.id)

  const trouble = () => {
    if (hostId !== null || !read) return null
    if (read.ok) return <NoHostsNotice />
    return (
      <Notice
        tone='warning'
        title={t('hostsFailed')}
        requestId={read.failure.requestId}
        retry={{ onRetry: () => router.refresh() }}
      />
    )
  }
  return { hosts, hostId, setHostId, trouble: trouble() }
}

/**
 * The chosen agent and what it offers a new machine. `trouble` takes the place of what needs the options while there are
 * none.
 */
export const useMachineHost = (source: NewMachineHosts | undefined, stored: string | null = null) => {
  const t = useTranslations('virtualMachines.provisioning')
  const failureText = useFailureText()
  const { trouble, ...host } = useChosenHost(source, stored)
  const query = useCreationOptions(host.hostId)
  return {
    ...host,
    options: query.data,
    trouble: query.isError ? (
      <Notice
        tone='warning'
        title={t('loadFailed')}
        description={failureText.message(query.error)}
        retry={{ onRetry: () => void query.refetch() }}
      />
    ) : (
      trouble
    )
  }
}
