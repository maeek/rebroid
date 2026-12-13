import { Section } from '@/components/ui/section'
import { EgressRouteValue } from '@/features/applications/components/egress-route/egress-route-value'
import { appOutboundAccessLabel } from '@/features/applications/domain/app-outbound-access'
import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import { ResourceLink } from '@/shared/ui/resource-link'
import { AppInfoRow } from './app-info-row'
import type { AppDefinition } from '@/features/applications/domain/app-definition'

export const AppInfoNetworkSection = ({
  app,
  canConfigureEgress,
  canViewBackendDetails,
  showEgressRoute = false
}: {
  app?: AppDefinition
  canConfigureEgress: boolean
  canViewBackendDetails: boolean
  showEgressRoute?: boolean
}) => (
  <Section
    surface='plain'
    title='Network'
    headingSpacing='default'
    contentClassName='flex-col'
  >
    {canConfigureEgress ? (
      <AppInfoRow
        label='Outbound access'
        value={
          app ? (
            <ResourceLink href={appResourceHref(app.id, 'network')}>{appOutboundAccessLabel(app)}</ResourceLink>
          ) : (
            'Loading…'
          )
        }
      />
    ) : null}
    {showEgressRoute ? (
      <AppInfoRow
        label='Internet route'
        value={
          app ? (
            <EgressRouteValue
              route={app.egressRoute}
              href={canConfigureEgress ? appResourceHref(app.id, 'network') : undefined}
            />
          ) : (
            'Loading…'
          )
        }
      />
    ) : null}
    {canViewBackendDetails ? (
      <>
        <AppInfoRow
          label='Network'
          value={app?.networkName ?? 'Loading…'}
          copyValue={app?.networkName}
        />
        <AppInfoRow
          label='ADB'
          value={app ? `${app.containerName}:${app.adbPort}` : 'Loading…'}
          copyValue={app ? `${app.containerName}:${app.adbPort}` : undefined}
        />
        <AppInfoRow
          label='Transport'
          value={app?.scrcpyTransport ?? 'Loading…'}
        />
      </>
    ) : null}
  </Section>
)
