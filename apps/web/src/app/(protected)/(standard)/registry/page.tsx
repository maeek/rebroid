import { RegistryPage } from '@/features/applications/apks/pages/registry/registry-page'

export default function Page({ searchParams }: { searchParams: Promise<{ view?: string | string[] }> }) {
  return <RegistryPage searchParams={searchParams} />
}
