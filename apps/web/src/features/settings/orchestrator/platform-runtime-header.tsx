import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { ResourceLink } from '@/shared/ui/resource-link'

export const PlatformRuntimeHeader = () => (
  <CompactPageHeader
    section={{ label: 'Administration', href: '/admin' }}
    title='Android defaults'
    description={
      <>
        Apply to every Android app that doesn’t override them. Viewer and list settings are in{' '}
        <ResourceLink href='/platform/console'>Console defaults</ResourceLink>.
      </>
    }
  />
)
