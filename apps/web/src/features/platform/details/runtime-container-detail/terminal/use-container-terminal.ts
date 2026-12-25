'use client'

import { useTranslations } from 'next-intl'
import { useTerminal } from '@/shared/ui/terminal/use-terminal'

const containerTerminalUrl = (id: string, startedAt: string, user: string) => {
  const url = new URL(`/terminal/docker/containers/${encodeURIComponent(id)}`, window.location.origin)
  url.protocol = 'wss:'
  url.searchParams.set('startedAt', startedAt)
  if (user) url.searchParams.set('user', user)
  return url
}

/** The terminal of a container's run, which `connect` opens as one of its users. */
export const useContainerTerminal = (id?: string, startedAt?: string) => {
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
      if (id && startedAt) await terminal.connect(containerTerminalUrl(id, startedAt, user))
    }
  }
}
