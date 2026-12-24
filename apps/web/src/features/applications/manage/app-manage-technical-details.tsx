'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Section } from '@/components/ui/section'
import { editorSectionClassName } from '@/components/ui/surface'
import { useFormatters } from '@/lib/use-formatters'
import { containerResourceHref, networkHref } from '@/shared/model/container-resource-href'
import { outboundEnforcement } from '@/shared/model/network/outbound-policy'
import { localDockerHostId } from '@/shared/model/platform/docker-host'
import { pagePath } from '@/shared/navigation/path'
import { DetailFields, type DetailField } from '@/shared/ui/detail-fields'
import { ResourceLink } from '@/shared/ui/resource-link'
import type { AppDefinition } from '@/features/applications/domain/app-definition'
import type { Route } from 'next'

export interface InspectedContainerCommand {
  containerId: string
  command: string
}

export const AppManageTechnicalDetails = ({
  app,
  canViewInfrastructure = false,
  inspectedCommand,
  loading = false
}: {
  app?: AppDefinition
  canViewInfrastructure?: boolean
  inspectedCommand?: InspectedContainerCommand | null
  loading?: boolean
}) => {
  const t = useTranslations('applications.manage.technical')
  const format = useFormatters()
  const resourceValue = (value: string | undefined, href: Route) =>
    canViewInfrastructure && value ? <ResourceLink href={href}>{value}</ResourceLink> : value
  const containerValue = (value: string | undefined) =>
    app?.containerId
      ? resourceValue(value, containerResourceHref({ hostId: localDockerHostId, id: app?.containerId }))
      : value
  const policyMessage = app?.networkPolicyResult?.hint ?? app?.networkPolicyResult?.message
  const adbAddress = `${app?.containerName}:${app?.adbPort}`
  const containerFields: DetailField[] = [
    {
      label: t('containerName'),
      value: containerValue(app?.containerName),
      copyValue: app?.containerName,
      code: true,
      fullWidth: true
    },
    {
      label: t('containerId'),
      value: app?.containerId ? containerValue(app?.containerId) : t('notCreated'),
      copyValue: app?.containerId ?? undefined,
      code: true,
      fullWidth: true
    },
    {
      label: t('image'),
      value: resourceValue(
        app?.containerImage,
        pagePath('/admin/docker/images/[hostId]/[id]', { hostId: localDockerHostId, id: app?.containerImage ?? '' })
      ),
      copyValue: app?.containerImage,
      code: true,
      fullWidth: true
    },
    {
      label: t('volume'),
      value: app?.profileMode === 'temporary' ? t('temporaryData') : app?.volumeName,
      copyValue: app?.profileMode === 'temporary' ? undefined : (app?.volumeName ?? undefined),
      code: true,
      fullWidth: true
    }
  ]
  const command = inspectedCommand?.containerId === app?.containerId ? inspectedCommand?.command : undefined
  if (loading || (canViewInfrastructure && app?.containerId))
    containerFields.push({
      label: t('containerCommand'),
      value: command ?? t('unavailable'),
      copyValue: command,
      code: true,
      fullWidth: true
    })
  const networkFields: DetailField[] = [
    {
      label: t('network'),
      value: resourceValue(app?.networkName, networkHref({ hostId: localDockerHostId, id: app?.networkName ?? '' })),
      copyValue: app?.networkName,
      code: true
    },
    { label: t('transport'), value: app?.scrcpyTransport },
    { label: t('adb'), value: adbAddress, copyValue: adbAddress, code: true, fullWidth: true },
    {
      label: t('firewallEnforcement'),
      value:
        app &&
        outboundEnforcement(app.status, { enabled: app.networkPolicyEnabled, result: app.networkPolicyResult }).label
    }
  ]
  if (app?.networkPolicyAppliedAt)
    networkFields.push({ label: t('lastFirewallCheck'), value: format.dateTime(app.networkPolicyAppliedAt) })
  if (policyMessage) networkFields.push({ label: t('policyMessage'), value: policyMessage, fullWidth: true })

  return (
    <>
      <DiagnosticsSection
        title={t('deviceTitle')}
        description={t('deviceDescription')}
      >
        <DetailFields
          loading={loading}
          fields={[
            { label: t('appId'), value: app?.id, copyValue: app?.id, code: true, fullWidth: true },
            {
              label: t('apk'),
              value: app?.apkOriginalName ?? t('noApk'),
              copyValue: app?.apkOriginalName ?? undefined
            },
            {
              label: t('profile'),
              value: app && t('profileValue', { name: app.profileName ?? 'default', mode: app.profileMode })
            },
            { label: t('updated'), value: app?.updatedAt ? format.dateTime(app.updatedAt) : undefined }
          ]}
        />
      </DiagnosticsSection>
      <DiagnosticsSection
        title={t('containerTitle')}
        description={t('containerDescription')}
      >
        <DetailFields
          loading={loading}
          fields={containerFields}
        />
      </DiagnosticsSection>
      <DiagnosticsSection
        title={t('networkTitle')}
        description={t('networkDescription')}
      >
        <DetailFields
          loading={loading}
          fields={networkFields}
        />
      </DiagnosticsSection>
    </>
  )
}

const DiagnosticsSection = ({
  title,
  description,
  children
}: {
  title: string
  description: string
  children: ReactNode
}) => (
  <Section
    title={title}
    description={description}
    surface='plain'
    headingSpacing='compact'
    className={editorSectionClassName}
  >
    {children}
  </Section>
)
