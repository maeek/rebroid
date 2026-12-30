'use client'

import { useCallback } from 'react'
import { useAddressFilters } from '@/shared/ui/data-grid/use-address-filters'
import { listedHostFilter } from './inventory-model'

const choices = { host: null }

/** The host that a list of what libvirt keeps is filtered to. It is known once the hosts are read. */
export const useHostFilter = (reads: readonly { hostId: string }[]) => {
  const { filters, setFilters, resetFilters } = useAddressFilters(choices)
  const setHost = useCallback((host: string) => setFilters({ host }), [setFilters])
  return { host: listedHostFilter(reads, filters.host), setHost, clearHost: resetFilters }
}

export type HostFilter = ReturnType<typeof useHostFilter>
