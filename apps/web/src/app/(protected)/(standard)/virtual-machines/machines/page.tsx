import { RawMachinesPageEntry } from '@/features/virtual-machines/admin/raw-machines-page-entry'
import { requireFeature } from '@/server/orchestrator/features'

export default async function RawMachinesPage({
  searchParams
}: {
  searchParams: Promise<{ host?: string | string[] }>
}) {
  await requireFeature('feature.virtual-machines')
  const { host } = await searchParams
  return <RawMachinesPageEntry host={typeof host === 'string' ? host : undefined} />
}
