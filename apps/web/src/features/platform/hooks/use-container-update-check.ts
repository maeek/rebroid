'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { sendBff } from '@/lib/http/bff'
import type { PlatformUpdateCheck } from '@/shared/contracts/platform'

const checkPaths = {
  containers: '/api/bff/platform/container-updates/check',
  images: '/api/bff/platform/image-updates/check'
} as const

export type CheckedResource = keyof typeof checkPaths

/** Asks the registries for newer images of the containers or of all images, and says what they answered. */
export const useUpdateCheck = (resource: CheckedResource, onChecked: () => void) => {
  const t = useTranslations('platform.containers.updates')
  const tPlatform = useTranslations('platform')
  const failureText = useFailureText()
  const [checking, setChecking] = useState(false)

  const check = async () => {
    if (checking) return
    setChecking(true)
    try {
      const { available, failed, checked, notReached, unavailableHosts } = await sendBff<PlatformUpdateCheck>(
        checkPaths[resource],
        {}
      )
      const unanswered = [
        failed > 0 ? t('checkFailedImages', { count: failed }) : null,
        notReached > 0 ? t('checkNotReached', { count: notReached }) : null,
        unavailableHosts.length > 0
          ? t('checkFailedHosts', { hosts: unavailableHosts.map(({ name }) => name).join(', ') })
          : null
      ].filter(text => text !== null)
      let title = tPlatform(`${resource}.updates.checked`, { count: available })
      if (checked === 0) title = tPlatform(`${resource}.updates.nothingToCheck`)
      // Those that did not answer may have one.
      else if (available === 0 && unanswered.length > 0) title = t('noneFound')
      toast({
        title,
        description: unanswered.join(' ') || undefined,
        variant: unanswered.length > 0 ? 'warning' : 'success'
      })
      onChecked()
    } catch (error) {
      toast({ title: t('checkFailed'), ...failureText.toastFields(error), variant: 'danger' })
    } finally {
      setChecking(false)
    }
  }

  return { checking, check }
}
