import { WorkspaceChoices } from '@/features/container-workspaces/create/workspace-choices'
import { AddDeviceChooserLoading } from '@/features/machines/add-device-chooser'
import { VirtualMachineChoices } from '@/features/virtual-machines/provisioning/virtual-machine-choices'

export default function NewMachineLoading() {
  return (
    <AddDeviceChooserLoading
      virtualMachines={<VirtualMachineChoices />}
      apps={<WorkspaceChoices />}
    />
  )
}
