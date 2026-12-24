import { Fragment } from 'react'
import { useTranslations } from 'next-intl'
import { containerResourceHref } from '@/shared/model/container-resource-href'
import { localDockerHostId } from '@/shared/model/platform/docker-host'
import { ResourceLink } from '@/shared/ui/resource-link'
import type { Route } from 'next'

type ConnectionLink = { href: Route; label: string; ariaLabel?: string; prefetch?: false }

export const ServiceConnectionLinks = ({
  containerId,
  showContainerLink = true,
  serviceName,
  relatedLinks = []
}: {
  containerId?: string
  showContainerLink?: boolean
  serviceName?: string
  relatedLinks?: ConnectionLink[]
}) => {
  const t = useTranslations('sharedUi.serviceLinks')
  const links = [...relatedLinks]
  if (containerId) {
    if (showContainerLink) {
      links.push({
        href: containerResourceHref({ hostId: localDockerHostId, id: containerId }),
        label: t('container'),
        ariaLabel: serviceName ? t('containerFor', { service: serviceName }) : undefined,
        prefetch: false
      })
    }
    links.push({
      href: containerResourceHref({ hostId: localDockerHostId, id: containerId }, 'logs'),
      label: t('logs'),
      ariaLabel: serviceName ? t('logsFor', { service: serviceName }) : undefined,
      prefetch: false
    })
  }

  if (!links.length) return null

  return (
    <div className='min-w-0 text-sm/6 touch:leading-11'>
      {links.map(({ href, label, ariaLabel, prefetch }, index) => (
        <Fragment key={href}>
          {index > 0 ? (
            <span
              aria-hidden='true'
              className='mx-1 text-foreground-muted'
            >
              {'\u00a0·\u00a0'}
            </span>
          ) : null}
          <ResourceLink
            href={href}
            aria-label={ariaLabel}
            prefetch={prefetch}
            className='touch:py-3.5'
          >
            {label}
          </ResourceLink>
        </Fragment>
      ))}
    </div>
  )
}
