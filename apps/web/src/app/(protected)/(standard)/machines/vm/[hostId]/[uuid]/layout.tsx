import type { ReactNode } from 'react'
import { VirtualMachineFrameEntry } from '@/features/virtual-machines/machine/machine-page-entry'

export default function VirtualMachineLayout({
  children,
  params
}: {
  children: ReactNode
  params: Promise<{ hostId: string; uuid: string }>
}) {
  return <VirtualMachineFrameEntry params={params}>{children}</VirtualMachineFrameEntry>
}
