'use client'

import { useCallback } from 'react'
import { useTranslations } from 'next-intl'
import { isRemoteDesktopProtocol } from '@/shared/model/machines/remote-desktop'

/** The name of a protocol. An orchestrator of a later release may know one that this console does not. */
export const useProtocolName = () => {
  const t = useTranslations('remoteDesktops.protocol')
  return useCallback((protocol: string) => t(isRemoteDesktopProtocol(protocol) ? protocol : 'unknown'), [t])
}
