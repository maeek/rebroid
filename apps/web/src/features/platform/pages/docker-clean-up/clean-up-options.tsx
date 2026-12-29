'use client'

import type { AriaAttributes, ComponentProps } from 'react'
import {
  cleanUpKinds,
  imageCleanUpScopes,
  maxCleanUpDays,
  type CleanUpKind,
  type ImageCleanUpScope
} from '@rebroid/core/contracts/docker-values'
import { useTranslations } from 'next-intl'
import { NumberInput, NumberInputSkeleton } from '@/components/ui/number-input'
import { SegmentedControl, SegmentedControlPlaceholder } from '@/components/ui/segmented-control'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { wholeNumberBetween } from '@/lib/whole-number'
import { SettingsField, SettingsSection } from '@/shared/ui/settings/settings-layout'
import type { DockerCleanUpSettings } from '@rebroid/core/contracts/docker-clean-up'

type AgedKind = Exclude<CleanUpKind, 'volumes'>
/** As the controls hold it: a number that is being typed may be empty. Volumes have no age to go by. */
export type CleanUpDraft = Record<AgedKind, { include: boolean; days: string }> & {
  volumes: { include: boolean }
  scope: ImageCleanUpScope
}

const bounds = { min: 0, max: maxCleanUpDays }

const agedDraft = ({ include, days }: { include: boolean; days: number }) => ({ include, days: String(days) })

export const draftOf = (settings: DockerCleanUpSettings): CleanUpDraft => ({
  containers: agedDraft(settings.containers),
  networks: agedDraft(settings.networks),
  images: agedDraft(settings.images),
  volumes: { include: settings.volumes.include },
  buildCache: agedDraft(settings.buildCache),
  scope: settings.images.scope
})

const daysOf = (value: string) => wholeNumberBetween(value, bounds.min, bounds.max)

/** Null while something cannot be saved. */
export const settingsOf = (draft: CleanUpDraft): DockerCleanUpSettings | null => {
  const containers = daysOf(draft.containers.days)
  const networks = daysOf(draft.networks.days)
  const images = daysOf(draft.images.days)
  const buildCache = daysOf(draft.buildCache.days)
  if (containers === null || networks === null || images === null || buildCache === null) return null
  return {
    containers: { include: draft.containers.include, days: containers },
    networks: { include: draft.networks.include, days: networks },
    images: { include: draft.images.include, scope: draft.scope, days: images },
    volumes: draft.volumes,
    buildCache: { include: draft.buildCache.include, days: buildCache }
  }
}

/** The age and the switch of one kind. The field around it says what describes them. */
const KindControls = ({
  kind,
  draft,
  loading,
  onChange,
  id,
  ...described
}: {
  kind: CleanUpKind
  draft: CleanUpDraft
  loading: boolean
  onChange: (draft: CleanUpDraft) => void
  id?: string
  'aria-describedby'?: string
  'aria-invalid'?: AriaAttributes['aria-invalid']
}) => {
  const t = useTranslations('platformCleanUp')
  const name = t(`kinds.${kind}`)
  if (loading)
    return (
      <div className='flex items-center gap-4'>
        {kind === 'volumes' ? null : <NumberInputSkeleton />}
        <Skeleton className='h-6 w-10 rounded-full' />
      </div>
    )
  return (
    <div className='flex items-center gap-4'>
      {kind === 'volumes' ? null : (
        <NumberInput
          {...described}
          aria-label={t('options.daysLabel', { kind: name })}
          unit={t('options.days')}
          min={bounds.min}
          max={bounds.max}
          step={1}
          value={draft[kind].days}
          onChange={event => onChange({ ...draft, [kind]: { ...draft[kind], days: event.target.value } })}
        />
      )}
      <Switch
        id={id}
        aria-describedby={described['aria-describedby']}
        aria-label={t('options.include', { kind: name })}
        checked={draft[kind].include}
        onCheckedChange={include => onChange({ ...draft, [kind]: { ...draft[kind], include } })}
      />
    </div>
  )
}

const KindField = (props: Pick<ComponentProps<typeof KindControls>, 'draft' | 'kind' | 'loading' | 'onChange'>) => {
  const { draft, kind } = props
  const t = useTranslations('platformCleanUp')
  const valid = kind === 'volumes' || daysOf(draft[kind].days) !== null
  return (
    <SettingsField
      field={kind}
      label={t(`kinds.${kind}`)}
      description={t(`options.${kind}`)}
      error={valid ? undefined : t('options.outOfBounds', bounds)}
    >
      <KindControls {...props} />
    </SettingsField>
  )
}

export const CleanUpOptions = ({
  draft,
  loading,
  onChange
}: {
  draft: CleanUpDraft
  loading: boolean
  onChange: (draft: CleanUpDraft) => void
}) => {
  const t = useTranslations('platformCleanUp.options')
  const scopes = imageCleanUpScopes.map(value => ({ value, label: t(value) }))
  return (
    <SettingsSection
      title={t('title')}
      description={t('description')}
    >
      {cleanUpKinds.flatMap(kind => [
        <KindField
          key={kind}
          kind={kind}
          draft={draft}
          loading={loading}
          onChange={onChange}
        />,
        ...(kind === 'images'
          ? [
              <SettingsField
                key='scope'
                field='scope'
                label={t('scope')}
                description={t('scopeHelp')}
              >
                {loading ? (
                  <SegmentedControlPlaceholder options={scopes} />
                ) : (
                  <SegmentedControl
                    aria-label={t('scope')}
                    value={draft.scope}
                    options={scopes}
                    onValueChange={scope => onChange({ ...draft, scope })}
                  />
                )}
              </SettingsField>
            ]
          : [])
      ])}
    </SettingsSection>
  )
}
