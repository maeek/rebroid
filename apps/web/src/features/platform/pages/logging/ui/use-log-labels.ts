'use client'

import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { logLevels, type LogService } from '../model/log-services'
import type { ContainerLogWindow } from '@/shared/model/platform/container-log-tail'
import type { AdjustableLogService, LogLevel } from '@rebroid/core/logging/log-level'

type LogWindowKey = 'all' | 'last15Minutes' | 'lastHour' | 'last24Hours'

const logWindowKeys: Record<string, LogWindowKey> = {
  null: 'all',
  [15 * 60]: 'last15Minutes',
  [60 * 60]: 'lastHour',
  [24 * 60 * 60]: 'last24Hours'
}

/** The message key for a container log time window; an unknown window reads as all time. */
export const logWindowKey = (logWindow: ContainerLogWindow): LogWindowKey => logWindowKeys[String(logWindow)] ?? 'all'

/** Translated names and descriptions for the logged services and their levels. */
export const useLogLabels = () => {
  const t = useTranslations('platformLogging')
  return useMemo(
    () => ({
      service: (service: LogService) => t(`services.${service}.label`),
      role: (service: LogService) => t(`services.${service}.role`),
      level: (level: LogLevel) => t(`levels.${level}`),
      levelOptions: logLevels.map(value => ({ value, label: t(`levels.${value}`) })),
      /** What a service writes at a level: each level adds to the one before it. */
      levelSummary: (service: AdjustableLogService, level: LogLevel) => {
        if (level === 'error' || level === 'warn') return t(`levelSummary.${level}`)
        return t(`services.${service}.${level}Summary`)
      },
      window: (logWindow: ContainerLogWindow) => t(`windows.${logWindowKey(logWindow)}`)
    }),
    [t]
  )
}

export type LogLabels = ReturnType<typeof useLogLabels>
