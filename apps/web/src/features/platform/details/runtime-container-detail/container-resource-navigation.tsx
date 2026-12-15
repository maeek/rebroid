import { IconBraces, IconFileText, IconLayoutDashboard, IconTerminal2 } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { containerResourceHref, type ContainerResourceView } from '@/shared/model/container-resource-href'
import { ResourceNavigation } from '@/shared/ui/resource-navigation'

const sections = [
  { id: 'overview', Icon: IconLayoutDashboard },
  { id: 'logs', Icon: IconFileText },
  { id: 'terminal', Icon: IconTerminal2 },
  { id: 'inspect', Icon: IconBraces }
] as const

export const ContainerResourceNavigation = ({ id, view }: { id?: string; view?: ContainerResourceView }) => {
  const t = useTranslations('platformDetails.navigation')

  return (
    <ResourceNavigation
      label={t('containerSections')}
      items={sections.map(({ id: section, Icon }) => ({
        id: section,
        label: t(`views.${section}`),
        icon: <Icon className='size-3.5' />,
        href: id ? containerResourceHref(id, section) : undefined,
        current: view === section
      }))}
    />
  )
}
