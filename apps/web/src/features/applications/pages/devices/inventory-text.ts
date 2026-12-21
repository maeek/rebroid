'use client'

import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { asDynamicTranslator } from '@/i18n/dynamic-translator'
import { connectExternalDeviceHref, newMachineHref, newVirtualMachineHref } from '@/shared/model/machines/machine-kinds'
import { virtualMachineState } from '@/shared/model/machines/virtual-machine-state'
import { useAppStatusLabel, useExternalDeviceStateLabel } from '@/shared/ui/app-icon/use-app-status-label'
import { useVirtualMachineStateText } from '@/shared/ui/machine-state/virtual-machine-state-badge'
import { inventoryChoices, type DeviceActionId, type InventoryDevice, type PackageMatch } from './inventory-model'
import type { addDeviceAction } from '@/shared/model/applications/add-device-action'

type ChoiceLabels<Filter extends keyof typeof inventoryChoices> = Record<
  (typeof inventoryChoices)[Filter][number],
  string
>

/** The device inventory's labels in the active language. */
export function useInventoryText() {
  const t = useTranslations('machines')
  const appStatus = useAppStatusLabel()
  const externalState = useExternalDeviceStateLabel()
  const virtualMachineText = useVirtualMachineStateText()
  return useMemo(() => {
    const dynamicT = asDynamicTranslator(t)
    const choices = <Filter extends keyof typeof inventoryChoices>(filter: Filter) =>
      Object.fromEntries(
        inventoryChoices[filter].map(id => [id, dynamicT(`filters.${filter}.${id}`)])
      ) as ChoiceLabels<Filter>
    return {
      source: (kind: InventoryDevice['kind']) => t(`source.${kind}`),
      status: (device: InventoryDevice) => {
        if (device.kind === 'vm')
          return virtualMachineText(virtualMachineState(device.machine, { stale: device.host?.stale })).text
        return device.kind === 'managed'
          ? appStatus(device.status, device.lifecycleStage)
          : externalState(device.connection.state)
      },
      packageMatch: (match: PackageMatch | null) => (match ? t(`packageMatch.${match.field}`, match) : null),
      action: (action: DeviceActionId) => t(`action.${action}`),
      addDevice: (add: NonNullable<ReturnType<typeof addDeviceAction>>) => {
        if (add.href === newMachineHref) return t('add.any')
        if (add.href === newVirtualMachineHref) return t('add.virtualMachine')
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
  }, [t, appStatus, externalState, virtualMachineText])
}
