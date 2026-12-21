import type { ReactNode } from 'react'
import { RawMachineFrameEntry } from '@/features/virtual-machines/admin/raw-machine-page-entry'

export default function RawMachineLayout({
  children,
  params
}: {
  children: ReactNode
  params: Promise<{ hostId: string; uuid: string }>
}) {
  return <RawMachineFrameEntry params={params}>{children}</RawMachineFrameEntry>
}
