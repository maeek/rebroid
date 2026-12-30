'use client'

import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { findSeen } from '@/shared/model/seen-pages'
import type { HostRead } from './inventory-model'
import type { HostReadStatus } from '@/shared/contracts/virtual-machines'
import type { AppPath } from '@/shared/navigation/pages'

/** What the list on `page` showed last about something on a host, for the page of that thing while it loads. */
export const useKnownInventoryItem = <List extends { host: HostReadStatus }, Item>(
  page: AppPath,
  hostId: string | undefined,
  find: (list: List) => Item | undefined
) => {
  const client = useQueryClient()
  const [found] = useState(() =>
    findSeen<readonly HostRead<List>[], Item>(client, page, reads => {
      const list = reads.find(read => read.hostId === hostId)?.list
      return list ? find(list) : undefined
    })
  )
  return found
}
