import { useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import type { RuntimeInventoryResource } from '../pages/runtime-inventory-page-headers'
import type { DockerHostsRead } from '@/shared/contracts/platform'

/** Names the hosts whose resources are missing from a list. */
export const UnavailableHostsNotice = ({
  resource,
  hosts
}: {
  resource: RuntimeInventoryResource
  hosts: DockerHostsRead['unavailableHosts']
}) => {
  const t = useTranslations('platform.hosts.unavailable')
  if (hosts.length === 0) return null
  return (
    <Notice
      tone='warning'
      title={t('title', { names: hosts.map(host => host.name).join(', ') })}
      description={t(resource)}
    />
  )
}
