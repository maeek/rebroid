'use client'

import { useQuery } from '@tanstack/react-query'
import { getBff } from '@/lib/http/bff'
import type { VirtualMachineTemplateList } from '@/shared/contracts/virtual-machines'

export const machineTemplatesQueryKey = ['virtual-machines', 'templates'] as const

/** The templates the account may use; administrators also get hidden ones and their recipes. */
export const useMachineTemplates = (initial?: VirtualMachineTemplateList) =>
  useQuery({
    queryKey: machineTemplatesQueryKey,
    queryFn: ({ signal }) => getBff<VirtualMachineTemplateList>('/api/bff/virtual-machines/templates', signal),
    initialData: initial,
    retry: false
  })
