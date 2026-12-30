'use client'

import { useQuery } from '@tanstack/react-query'
import { sendBff } from '@/lib/http/bff'
import type { VirtualMachineImportPlan } from '@/shared/contracts/virtual-machines'

/** The text of a file. Each edit of it is a new text with an id of its own. */
export type DomainText = { id: string; xml: string }

export const domainText = (xml: string): DomainText => ({ id: crypto.randomUUID(), xml })

/**
 * What a domain XML becomes on a host. The text stays out of the key, where the cache would keep a copy of it: its id
 * stands for it.
 */
export const useImportPlan = (hostId: string | null, text: DomainText) =>
  useQuery({
    queryKey: ['virtual-machines', 'import-plan', hostId, text.id],
    queryFn: ({ signal }) =>
      sendBff<VirtualMachineImportPlan>(
        `/api/bff/virtual-machines/hosts/${encodeURIComponent(hostId ?? '')}/machines/import/plan`,
        { xml: text.xml },
        'POST',
        signal
      ),
    enabled: hostId !== null,
    retry: false,
    staleTime: 30_000
  })
