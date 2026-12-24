import { IconBraces, IconFileText, IconLayoutDashboard, IconTerminal2 } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { containerResourceHref, type ContainerResourceView } from '@/shared/model/container-resource-href'
import { isLocalDockerHost } from '@/shared/model/platform/docker-host'
import { ResourceNavigation } from '@/shared/ui/resource-navigation'

const sections = [
  { id: 'overview', Icon: IconLayoutDashboard },
  { id: 'logs', Icon: IconFileText },
  { id: 'terminal', Icon: IconTerminal2 },
  { id: 'inspect', Icon: IconBraces }
] as const

export const ContainerResourceNavigation = ({
  hostId,
  id,
  view
}: {
  hostId?: string
  id?: string
  view?: ContainerResourceView
}) => {
  const t = useTranslations('platformDetails.navigation')
  // Only containers of Rebroid's own host have a terminal.
  const shown = sections.filter(section => section.id !== 'terminal' || !hostId || isLocalDockerHost(hostId))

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
