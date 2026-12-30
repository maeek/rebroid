'use client'

import { useStreamedQuery } from '@/hooks/use-streamed-query'
import { getBff } from '@/lib/http/bff'
import type { VirtualMachineTemplateList } from '@/shared/contracts/virtual-machines'
import type { PageRead, Streamed } from '@/shared/model/streamed'

export const machineTemplatesQueryKey = ['virtual-machines', 'templates'] as const

export type MachineTemplatesRead = Streamed<PageRead<VirtualMachineTemplateList>>

/**
 * The templates the account may use; administrators also get hidden ones and their recipes. Until the read of the page
 * answers they are what this browser saw last, `outdated`, or undefined.
 */
export const useMachineTemplates = (source: MachineTemplatesRead | undefined) => {
  const { data, ...read } = useStreamedQuery(source, {
    queryKey: machineTemplatesQueryKey,
    queryFn: ({ signal }) => getBff<VirtualMachineTemplateList>('/api/bff/virtual-machines/templates', signal),
    retry: false
  })
  return { templates: data?.templates, ...read }
}
