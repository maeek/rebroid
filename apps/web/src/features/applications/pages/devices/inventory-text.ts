'use client'

import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { useAppStatusLabel, useExternalDeviceStateLabel } from '@/shared/ui/app-icon/use-app-status-label'
import { inventoryChoices, type DeviceActionId, type InventoryDevice, type PackageMatch } from './inventory-model'
import type { addDeviceAction } from '@/shared/model/applications/add-device-action'

type ChoiceLabels<Filter extends keyof typeof inventoryChoices> = Record<
  (typeof inventoryChoices)[Filter][number],
  string
>

/** The device inventory's labels in the active language. */
export function useInventoryText() {
  const t = useTranslations('applications.devices')
  const appStatus = useAppStatusLabel()
  const externalState = useExternalDeviceStateLabel()
  return useMemo(() => {
    const choices = <Filter extends keyof typeof inventoryChoices>(filter: Filter) =>
      Object.fromEntries(
        inventoryChoices[filter].map(id => [id, t(`filters.${filter}.${id}` as Parameters<typeof t>[0])])
      ) as ChoiceLabels<Filter>
    return {
      source: (kind: InventoryDevice['kind']) => t(`source.${kind}`),
      status: (device: InventoryDevice) =>
        device.kind === 'managed'
          ? appStatus(device.status, device.lifecycleStage)
          : externalState(device.connection.state),
      packageMatch: (match: PackageMatch | null) => (match ? t(`packageMatch.${match.field}`, match) : null),
      action: (action: DeviceActionId) => t(`action.${action}`),
      addDevice: (add: NonNullable<ReturnType<typeof addDeviceAction>>) => {
        if (add.href === '/devices/new') return t('add.any')
        return add.href.endsWith('kind=managed') ? t('add.managed') : t('add.external')
      },
      choices: {
        source: choices('source'),
        status: choices('status'),
        owner: choices('owner'),
        sort: choices('sort'),
        view: choices('view')
      }
    }
  }, [t, appStatus, externalState])
}

export type InventoryText = ReturnType<typeof useInventoryText>
