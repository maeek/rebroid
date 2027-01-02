'use client'

import { createElement, type ComponentType } from 'react'
import { IconArrowRight } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { MutationSwitch } from '@/components/ui/mutation-switch'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { neededComposeParts } from '@/shared/capabilities/deployment'
import { DeploymentSetupLinks } from '@/shared/ui/deployment-setup/deployment-setup'
import { ResourceLink } from '@/shared/ui/resource-link'
import { SettingsSection, SettingsSections } from '@/shared/ui/settings/settings-layout'
import { missingFeatureDependency } from './feature-dependencies'
import {
  featureDestination,
  featureDocs,
  featureIcon,
  featureLabel,
  groupFeaturesForDisplay
} from './feature-presentation'
import { getEffectiveFeatureStatus } from './feature-status'
import { ServerSshSetting } from './server-ssh-setting'
import type { FeatureFlagKey, FeatureFlagState } from '@/shared/contracts/feature-flags'
import type { ComposePartId } from '@/shared/model/deployment/compose-parts'

/** The setting of a feature that has only one, in the place of the link to a page. */
const featureSettings: Partial<Record<FeatureFlagKey, ComponentType>> = {
  'feature.remote-desktops': ServerSshSetting
}

type FeatureRowProps = {
  feature: FeatureFlagState
  missingDependency: FeatureFlagKey | null
  /** What it needs from the Compose file. */
  composeParts: readonly ComposePartId[]
  pendingKey: string | null
  savedKey?: string | null
  loading: boolean
  onUpdate: (key: FeatureFlagKey, enabled: boolean) => Promise<void>
  onRetry?: (key: FeatureFlagKey) => void
}

const FeatureRow = ({
  feature,
  missingDependency,
  composeParts,
  pendingKey,
  savedKey,
  loading,
  onUpdate,
  onRetry
}: FeatureRowProps) => {
  const t = useTranslations('platformFeatures')
  const label = featureLabel(feature.key, t)
  const status = getEffectiveFeatureStatus(feature, t)
  // Healthy states need no badge; only exceptions are called out.
  const exceptional = status.kind !== 'active' && status.kind !== 'off'
  const destination = featureDestination(feature, t)
  const Setting = !loading && feature.supported && feature.enabled ? featureSettings[feature.key] : undefined
  const description = (() => {
    if (loading) return feature.description
    if (exceptional) return status.description
    if (missingDependency) return t('row.requires', { feature: featureLabel(missingDependency, t) })
    return feature.description
  })()
  return (
    <div
      id={feature.key}
      className={cn(
        'grid min-w-0 scroll-mt-[calc(var(--console-top-inset)+2rem)] items-center gap-x-4 gap-y-2 px-6 py-4 max-sm:px-4 touch:py-5',
        'grid-cols-[auto_minmax(0,1fr)_auto_auto] [grid-template-areas:"icon_text_link_switch"]',
        '@max-[34rem]/settings-panel:grid-cols-[minmax(0,1fr)_auto] @max-[34rem]/settings-panel:[grid-template-areas:"text_switch"_"link_link"]'
      )}
    >
      <span
        aria-hidden='true'
        className={cn(
          'flex size-9 shrink-0 items-center justify-center rounded-control [grid-area:icon] @max-[34rem]/settings-panel:hidden',
          feature.supported ? 'bg-primary/10 text-primary' : 'bg-control text-foreground-muted'
        )}
      >
        {createElement(featureIcon(feature.key), { className: 'size-5' })}
      </span>
      <div className='grid min-w-0 gap-1 [grid-area:text]'>
        <div className='flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1'>
          <span
            className={cn('font-medium', !feature.supported && 'text-foreground-muted')}
            title={feature.key}
          >
            {label}
          </span>
          {!loading && exceptional ? <Badge variant={status.tone}>{status.label}</Badge> : null}
          {!loading && status.retryable && onRetry ? (
            <Button
              type='button'
              size='sm'
              variant='outline'
              disabled={pendingKey !== null}
              aria-label={t('row.retry', { feature: label })}
              onClick={() => onRetry(feature.key)}
            >
              {t('row.retryShort')}
            </Button>
          ) : null}
        </div>
        <p className='text-xs leading-5 text-foreground-muted touch:text-sm/5'>{description}</p>
        {loading ? null : (
          <DeploymentSetupLinks
            name={label}
            docs={featureDocs(feature.key)}
            parts={composeParts}
            missing={!feature.supported}
          />
        )}
      </div>
      {destination && !loading ? (
        <ResourceLink
          href={destination.href}
          className='inline-flex min-h-8 items-center gap-1.5 justify-self-end text-sm whitespace-nowrap [grid-area:link] @max-[34rem]/settings-panel:justify-self-start'
        >
          {destination.label}
          <IconArrowRight
            aria-hidden='true'
            className='size-4 shrink-0'
          />
        </ResourceLink>
      ) : null}
      {Setting ? (
        <div className='justify-self-end [grid-area:link] @max-[34rem]/settings-panel:justify-self-start'>
          <Setting />
        </div>
      ) : null}
      <div className='flex justify-end [grid-area:switch] @max-[34rem]/settings-panel:self-start @max-[34rem]/settings-panel:pt-0.5'>
        {loading ? <Skeleton className='h-6 w-10 rounded-full' /> : null}
        {!loading && feature.supported ? (
          <MutationSwitch
            checked={feature.enabled}
            disabled={pendingKey !== null || (!feature.enabled && missingDependency !== null)}
            pending={pendingKey === feature.key}
            success={savedKey === feature.key}
            aria-label={feature.enabled ? t('row.disable', { feature: label }) : t('row.enable', { feature: label })}
            onCheckedChange={enabled => void onUpdate(feature.key, enabled)}
          />
        ) : null}
      </div>
    </div>
  )
}

export const FeaturesList = ({
  features,
  pendingKey,
  savedKey,
  onUpdate,
  onRetry,
  loading = false
}: {
  features: FeatureFlagState[]
  pendingKey: string | null
  savedKey?: string | null
  onUpdate: (key: FeatureFlagKey, enabled: boolean) => Promise<void>
  onRetry?: (key: FeatureFlagKey) => void
  loading?: boolean
}) => {
  const t = useTranslations('platformFeatures')
  const isSupported = (key: FeatureFlagKey) => features.find(feature => feature.key === key)?.supported ?? true
  return (
    <SettingsSections>
      {groupFeaturesForDisplay(features, t).map(group => (
        <SettingsSection
          key={group.id}
          title={group.title}
          description={group.description}
        >
          {group.features.map(feature => (
            <FeatureRow
              key={feature.key}
              feature={feature}
              missingDependency={missingFeatureDependency(feature, features)}
              composeParts={neededComposeParts([feature.key], isSupported)}
              pendingKey={pendingKey}
              savedKey={savedKey}
              loading={loading}
              onUpdate={onUpdate}
              onRetry={onRetry}
            />
          ))}
        </SettingsSection>
      ))}
    </SettingsSections>
  )
}
