import {
  IconActivity,
  IconAdjustments,
  IconBraces,
  IconDatabase,
  IconFileText,
  IconLayoutDashboard,
  IconNetwork,
  IconTerminal2
} from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { containerResourceHref, type ContainerResourceView } from '@/shared/model/container-resource-href'
import { isLocalDockerHost } from '@/shared/model/platform/docker-host'
import { ResourceNavigation } from '@/shared/ui/resource-navigation'

const sections = [
  { id: 'overview', Icon: IconLayoutDashboard },
  { id: 'logs', Icon: IconFileText },
  { id: 'processes', Icon: IconActivity },
  { id: 'terminal', Icon: IconTerminal2 },
  { id: 'networks', Icon: IconNetwork },
  { id: 'storage', Icon: IconDatabase },
  { id: 'configuration', Icon: IconAdjustments },
  { id: 'inspect', Icon: IconBraces }
] as const

export const ContainerResourceNavigation = ({
  hostId,
  id,
  view,
  terminal = true
}: {
  hostId?: string
  id?: string
  view?: ContainerResourceView
  /** Whether the container's host and the account allow a terminal. */
  terminal?: boolean
}) => {
  const t = useTranslations('platformDetails.navigation')
  // Only containers of Rebroid's own host have a terminal.
  const shown = sections.filter(
    section => section.id !== 'terminal' || (terminal && (!hostId || isLocalDockerHost(hostId)))
  )

  return (
    <ResourceNavigation
      label={t('containerSections')}
      items={shown.map(({ id: section, Icon }) => ({
        id: section,
        label: t(`views.${section}`),
        icon: <Icon className='size-3.5' />,
        href: hostId && id ? containerResourceHref({ hostId, id }, section) : undefined,
        current: view === section
      }))}
    />
  )
}
