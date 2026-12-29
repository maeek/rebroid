import { IconAdjustments, IconBraces, IconLayoutDashboard } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import {
  platformResourceSections,
  platformResourceViewHref,
  volumeResourceSections,
  type PlatformResourceView
} from '@/shared/model/platform/platform-resource-view'
import { ResourceNavigation } from '@/shared/ui/resource-navigation'
import type { Route } from 'next'

const icons = { overview: IconLayoutDashboard, configuration: IconAdjustments, inspect: IconBraces }

type Resource = 'image' | 'network' | 'volume'

const views: Record<Resource, readonly PlatformResourceView[]> = {
  image: ['overview', ...platformResourceSections],
  network: ['overview', ...platformResourceSections],
  volume: ['overview', ...volumeResourceSections]
}

export const PlatformResourceViewNavigation = ({
  resource,
  path,
  view
}: {
  resource: Resource
  /** The resource page path; undefined while loading. */
  path?: Route
  view: PlatformResourceView
}) => {
  const t = useTranslations('platformDetails.navigation')

  return (
    <ResourceNavigation
      label={t(`${resource}Sections`)}
      items={views[resource].map(id => {
        const Icon = icons[id]
        return {
          id,
          label: t(`views.${id}`),
          icon: <Icon className='size-3.5' />,
          href: path ? platformResourceViewHref(path, id) : undefined,
          current: view === id
        }
      })}
    />
  )
}
