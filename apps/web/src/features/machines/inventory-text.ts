'use client'

import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { asDynamicTranslator } from '@/i18n/dynamic-translator'
import { inventoryChoices } from '@/shared/model/machines/machine-inventory'

type ChoiceLabels<Filter extends keyof typeof inventoryChoices> = Record<
  (typeof inventoryChoices)[Filter][number],
  string
>

/** The labels of the filter and sort choices every kind shares, in the active language. */
export function useInventoryChoices() {
  const t = useTranslations('machines')
  return useMemo(() => {
    const dynamicT = asDynamicTranslator(t)
    const choices = <Filter extends keyof typeof inventoryChoices>(filter: Filter) =>
      Object.fromEntries(
        inventoryChoices[filter].map(id => [id, dynamicT(`filters.${filter}.${id}`)])
      ) as ChoiceLabels<Filter>
    return {
      status: choices('status'),
      owner: choices('owner'),
      sort: choices('sort'),
      view: choices('view')
    }
  }, [t])
}
