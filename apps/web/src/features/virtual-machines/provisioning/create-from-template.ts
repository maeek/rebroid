'use client'

import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { createVirtualMachineFromTemplateAction } from '@/server/orchestrator/virtual-machines/actions/provisioning-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { virtualMachineViewHref } from '@/shared/model/machines/virtual-machine-links'
import { virtualMachineListQueryKey } from '@/shared/model/virtual-machines/query-keys'
import { useMachineCreatedToast } from './use-machine-created-toast'
import { machineTemplatesQueryKey } from './use-machine-templates'
import type { MachineColorKey } from '@rebroid/core/machines/colors'

/** Makes a machine from a template and opens its page. Throws when it fails. */
export const useCreateFromTemplate = () => {
  const router = useRouter()
  const queryClient = useQueryClient()
  const reportCreated = useMachineCreatedToast()
  return async (
    templateId: string,
    { name, color, start }: { name: string; color: MachineColorKey | null; start: boolean }
  ) => {
    const created = unwrapActionResult(
      await createVirtualMachineFromTemplateAction({
        templateId,
        machine: { displayName: name.trim() || null, color, start }
      })
    )
    const { machine } = created
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: virtualMachineListQueryKey }),
      queryClient.invalidateQueries({ queryKey: machineTemplatesQueryKey })
    ])
    reportCreated(created, start)
    router.push(virtualMachineViewHref(machine.hostId, machine.uuid))
  }
}
