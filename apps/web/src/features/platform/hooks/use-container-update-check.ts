'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { sendBff } from '@/lib/http/bff'
import type { PlatformUpdateCheck } from '@/shared/contracts/platform'

/** Asks the registries for newer images, and says what they answered. */
export const useContainerUpdateCheck = (onChecked: () => void) => {
  const t = useTranslations('platform.containers.updates')
  const failureText = useFailureText()
  const [checking, setChecking] = useState(false)

  const check = async () => {
    if (checking) return
    setChecking(true)
    try {
      const { available, failed, checked, unavailableHosts } = await sendBff<PlatformUpdateCheck>(
        '/api/bff/platform/container-updates/check',
        {}
      )
      const unanswered = [
        failed > 0 ? t('checkFailedImages', { count: failed }) : null,
        unavailableHosts.length > 0
          ? t('checkFailedHosts', { hosts: unavailableHosts.map(({ name }) => name).join(', ') })
          : null
      ].filter(text => text !== null)
      toast({
        title: checked === 0 ? t('nothingToCheck') : t('checked', { count: available }),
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
