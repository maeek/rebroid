'use client'

import { useTranslations } from 'next-intl'
import { useTerminal } from '@/shared/ui/terminal/use-terminal'
import type { DockerResourceRef } from '@/shared/contracts/platform'

const containerTerminalUrl = ({ hostId, id }: DockerResourceRef, startedAt: string, user: string) => {
  const url = new URL(`/terminal/docker/containers/${encodeURIComponent(id)}`, window.location.origin)
  url.protocol = 'wss:'
  url.searchParams.set('hostId', hostId)
  url.searchParams.set('startedAt', startedAt)
  if (user) url.searchParams.set('user', user)
  return url
}

/** The terminal of a container's run, which `connect` opens as one of its users. */
export const useContainerTerminal = (container?: DockerResourceRef, startedAt?: string) => {
  const t = useTranslations('platformDetails.terminal.messages')
  const terminal = useTerminal({
    messages: {
      inputOverflow: t('inputOverflow'),
      exited: t('exited'),
      exitedWithCode: code => t('exitedWithCode', { code }),
      ended: t('ended'),
      connectFailed: t('connectFailed'),
      initFailed: t('initFailed'),
      disconnected: t('disconnected')
    }
  })
  return {
    ...terminal,
    connect: async (user: string) => {
      if (container && startedAt) await terminal.connect(containerTerminalUrl(container, startedAt, user))
    }
  }
}
