import { HostPageEntry } from '@/features/virtual-machines/hosts/host-page-entry'

export default function VirtualMachineHostPage({ params }: { params: Promise<{ hostId: string }> }) {
  return <HostPageEntry params={params} />
}
