'use client'

import { useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { getBff } from '@/lib/http/bff'
import { saveBlob } from '@/lib/save-url'
import { virtualMachineName } from '@/shared/model/machines/machine-list-item'
import { machineXmlFileName } from '@/shared/model/virtual-machines/machine-xml-file-name'
import type { VirtualMachineSummary, VirtualMachineXml } from '@/shared/contracts/virtual-machines'

/** Downloads the domain XML of a machine, or explains in a toast why it could not. The file can be imported again. */
export const useExportMachineDefinition = () => {
  const t = useTranslations('virtualMachines.machine.exportFile')
  const failureText = useFailureText()
  return async (machine: VirtualMachineSummary) => {
    const { hostId, uuid, name } = machine
    try {
      const { xml } = await getBff<VirtualMachineXml>(
        `/api/bff/virtual-machines/machines/${encodeURIComponent(hostId)}/${encodeURIComponent(uuid)}/xml`
      )
      const file = machineXmlFileName(name)
      saveBlob(new Blob([xml], { type: 'application/xml' }), file)
      toast({ title: t('exported'), description: t('exportedDescription', { file }), variant: 'success' })
    } catch (error) {
      failureText.toast(t('failed', { name: virtualMachineName(machine) }), error)
    }
  }
}
