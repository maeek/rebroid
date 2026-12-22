import { RawMachinesPageEntry } from '@/features/virtual-machines/admin/raw-machines-page-entry'
import { requireFeature } from '@/server/orchestrator/features'
import { pageMetadata } from '@/shared/navigation/page-metadata'

export const generateMetadata = pageMetadata('/admin/virtual-machines/machines')

export default async function RawMachinesPage({
  searchParams
}: {
  searchParams: Promise<{ host?: string | string[] }>
}) {
  await requireFeature('feature.virtual-machines')
  const { host } = await searchParams
  return <RawMachinesPageEntry host={typeof host === 'string' ? host : undefined} />
}
