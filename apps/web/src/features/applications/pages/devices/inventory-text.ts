'use client'

import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { asDynamicTranslator } from '@/i18n/dynamic-translator'
import { connectExternalDeviceHref, newMachineHref } from '@/shared/model/machines/machine-kinds'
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
    const dynamicT = asDynamicTranslator(t)
    const choices = <Filter extends keyof typeof inventoryChoices>(filter: Filter) =>
      Object.fromEntries(
        inventoryChoices[filter].map(id => [id, dynamicT(`filters.${filter}.${id}`)])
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
        if (add.href === newMachineHref) return t('add.any')
        return add.href === connectExternalDeviceHref ? t('add.external') : t('add.managed')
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
