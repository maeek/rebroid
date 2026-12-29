'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import { shortImageReference } from '@/shared/model/runtime-image/image-display-name'
import { HostName } from '@/shared/ui/host-name'
import type {
  DockerHostsRead,
  PlatformContainersGridResult,
  PlatformContainersGridQuery,
  PlatformImagesGridResult,
  PlatformImagesGridQuery,
  PlatformNetworksGridResult,
  PlatformNetworksGridQuery,
  PlatformVolumesGridResult,
  PlatformVolumesGridQuery
} from '@/shared/contracts/platform'

const all = 'all'

type FilterSelectProps = {
  label: string
  value?: string
  allLabel: string
  onValueChange: (value: string | undefined) => void
} & (
  | { searchable?: false; options: Array<{ value: string; label?: ReactNode }> }
  | { searchable: true; options: Array<{ value: string; label?: string }> }
)

/** A filter can be on before the list has come, or name something that is gone. */
const withChosen = <Option extends { value: string }>(options: Option[], value?: string) =>
  value === undefined || value === all || options.some(option => option.value === value)
    ? options
    : [{ value } as Option, ...options]

const FilterSelect = ({ label, value, options, allLabel, onValueChange, searchable }: FilterSelectProps) => (
  <FormField
    label={label}
    layout='vertical'
  >
    {searchable ? (
      <SingleSelectCombobox
        value={value ?? all}
        options={[
          { value: all, label: allLabel },
          ...withChosen(options, value).map(option => ({ value: option.value, label: option.label ?? option.value }))
        ]}
        onValueChange={next => onValueChange(next === all ? undefined : next)}
      />
    ) : (
      <Select
        value={value ?? all}
        onValueChange={nextValue => onValueChange(nextValue === all ? undefined : nextValue)}
      >
        <SelectTrigger className='w-full'>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={all}>{allLabel}</SelectItem>
          {withChosen(options, value).map(option => (
            <SelectItem
              key={option.value}
              value={option.value}
            >
              {option.label ?? option.value}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    )}
  </FormField>
)

/** Only for a list that covers more than one host. */
const HostFilter = ({
  hosts,
  value,
  onUpdate
}: {
  hosts: DockerHostsRead['hosts']
  value?: string
  onUpdate: (patch: { host?: string }) => void
}) => {
  const t = useTranslations('platform.filters')
  if (hosts.length < 2) return null
  return (
    <FilterSelect
      label={t('host')}
      value={value}
      options={hosts.map(host => ({
        value: host.id,
        label: (
          <HostName
            hostId={host.id}
            name={host.name}
          />
        )
      }))}
      allLabel={t('anyHost')}
      onValueChange={host => onUpdate({ host })}
    />
  )
}

export const RuntimeContainerFilters = ({
  page,
  query,
  onUpdate
}: {
  page: PlatformContainersGridResult
  query: PlatformContainersGridQuery
  onUpdate: (patch: Partial<PlatformContainersGridQuery>) => void
}) => {
  const t = useTranslations('platform.filters.containers')
  const tUpdates = useTranslations('platform.images.updates')
  return (
    <>
      <HostFilter
        hosts={page.hosts}
        value={query.host}
        onUpdate={onUpdate}
      />
      <FilterSelect
        label={t('state')}
        value={query.state}
        options={page.facets.states.map(value => ({ value }))}
        allLabel={t('anyState')}
        onValueChange={state => onUpdate({ state })}
      />
      <FilterSelect
        label={t('project')}
        searchable
        value={query.project}
        options={page.facets.projects.map(value => ({ value }))}
        allLabel={t('anyProject')}
        onValueChange={project => onUpdate({ project })}
      />
      <FilterSelect
        label={t('application')}
        searchable
        value={query.application}
        options={page.facets.applications.map(value => ({
          value,
          label: page.facets.applicationNames?.[value] ?? value
        }))}
        allLabel={t('anyApplication')}
        onValueChange={application => onUpdate({ application })}
      />
      <FilterSelect
        label={t('image')}
        searchable
        value={query.image}
        options={[
          ...page.facets.images,
          // Another page may ask for the containers of an image by its id.
          ...(query.image && !page.facets.images.includes(query.image) ? [query.image] : [])
        ].map(value => ({ value, label: shortImageReference(value) }))}
        allLabel={t('anyImage')}
        onValueChange={image => onUpdate({ image })}
      />
      <FilterSelect
        label={t('network')}
        searchable
        value={query.network}
        options={page.facets.networks.map(value => ({ value }))}
        allLabel={t('anyNetwork')}
        onValueChange={network => onUpdate({ network })}
      />
      {page.facets.updates.length > 0 || query.update ? (
        <FilterSelect
          label={t('update')}
          value={query.update}
          options={[
            { value: 'available', label: tUpdates('available') },
            { value: 'current', label: tUpdates('current') },
            { value: 'failed', label: tUpdates('failed') },
            { value: 'unchecked', label: tUpdates('notChecked') },
            { value: 'local', label: tUpdates('local') }
          ]}
          allLabel={t('anyUpdate')}
          onValueChange={update => onUpdate({ update: update as PlatformContainersGridQuery['update'] })}
        />
      ) : null}
    </>
  )
}

export const RuntimeImageFilters = ({
  page,
  query,
  onUpdate
}: {
  page: PlatformImagesGridResult
  query: PlatformImagesGridQuery
  onUpdate: (patch: Partial<PlatformImagesGridQuery>) => void
}) => {
  const t = useTranslations('platform.filters.images')
  const tStates = useTranslations('platform.images.updates')
  // Most lists have no such image, and one filter that is on has to stay in reach.
  const showAndroid =
    page.facets.android ||
    Boolean(query.androidVersion || query.architecture) ||
    [query.runtimeKind, query.gmsMode].some(value => value && value !== 'all')
  return (
    <>
      <HostFilter
        hosts={page.hosts}
        value={query.host}
        onUpdate={onUpdate}
      />
      <FilterSelect
        label={t('usage')}
        value={query.usage === 'all' ? undefined : query.usage}
        options={[
          { value: 'in-use', label: t('inUse') },
          { value: 'unused', label: t('unused') },
          { value: 'unknown', label: t('unknownUsage') }
        ]}
        allLabel={t('anyUsage')}
        onValueChange={usage => onUpdate({ usage: (usage as PlatformImagesGridQuery['usage']) ?? 'all' })}
      />
      <FilterSelect
        label={t('status')}
        value={query.status}
        options={[
          { value: 'available', label: tStates('available') },
          { value: 'current', label: tStates('current') },
          { value: 'failed', label: tStates('failed') },
          { value: 'unchecked', label: tStates('notChecked') },
          { value: 'local', label: tStates('local') }
        ]}
        allLabel={t('anyStatus')}
        onValueChange={status => onUpdate({ status: status as PlatformImagesGridQuery['status'] })}
      />
      {showAndroid ? (
        <AndroidImageFilters
          page={page}
          query={query}
          onUpdate={onUpdate}
        />
      ) : null}
    </>
  )
}

/** What Android an image holds. */
const AndroidImageFilters = ({
  page,
  query,
  onUpdate
}: {
  page: PlatformImagesGridResult
  query: PlatformImagesGridQuery
  onUpdate: (patch: Partial<PlatformImagesGridQuery>) => void
}) => {
  const t = useTranslations('platform.filters.images')
  return (
    <>
      <FilterSelect
        label={t('runtimeKind')}
        value={query.runtimeKind === 'all' ? undefined : query.runtimeKind}
        options={[
          { value: 'redroid', label: 'Redroid' },
          { value: 'generic', label: t('generic') }
        ]}
        allLabel={t('anyRuntime')}
        onValueChange={runtimeKind =>
          onUpdate({ runtimeKind: (runtimeKind as PlatformImagesGridQuery['runtimeKind']) ?? 'all' })
        }
      />
      <FilterSelect
        label={t('androidVersion')}
        value={query.androidVersion}
        options={page.facets.androidVersions.map(value => ({ value }))}
        allLabel={t('anyVersion')}
        onValueChange={androidVersion => onUpdate({ androidVersion })}
      />
      <FilterSelect
        label={t('architecture')}
        value={query.architecture}
        options={page.facets.architectures.map(value => ({ value }))}
        allLabel={t('anyArchitecture')}
        onValueChange={architecture => onUpdate({ architecture })}
      />
      <FilterSelect
        label={t('googleServices')}
        value={query.gmsMode === 'all' ? undefined : query.gmsMode}
        options={[
          { value: 'none', label: t('noGoogleServices') },
          { value: 'microg', label: 'microG' },
          { value: 'gapps', label: 'Google Play' }
        ]}
        allLabel={t('anyMode')}
        onValueChange={gmsMode => onUpdate({ gmsMode: (gmsMode as PlatformImagesGridQuery['gmsMode']) ?? 'all' })}
      />
    </>
  )
}

export const RuntimeNetworkFilters = ({
  page,
  query,
  onUpdate
}: {
  page: PlatformNetworksGridResult
  query: PlatformNetworksGridQuery
  onUpdate: (patch: Partial<PlatformNetworksGridQuery>) => void
}) => {
  const t = useTranslations('platform.filters.networks')
  return (
    <>
      <HostFilter
        hosts={page.hosts}
        value={query.host}
        onUpdate={onUpdate}
      />
      <FilterSelect
        label={t('driver')}
        value={query.driver}
        options={page.facets.drivers.map(value => ({ value }))}
        allLabel={t('anyDriver')}
        onValueChange={driver => onUpdate({ driver })}
      />
      <FilterSelect
        label={t('dockerScope')}
        value={query.dockerScope}
        options={page.facets.scopes.map(value => ({ value }))}
        allLabel={t('anyScope')}
        onValueChange={dockerScope => onUpdate({ dockerScope })}
      />
      <FilterSelect
        label={t('characteristic')}
        value={query.trait === 'all' ? undefined : query.trait}
        options={[
          { value: 'internal', label: t('internal') },
          { value: 'attachable', label: t('attachable') },
          { value: 'ingress', label: t('ingress') }
        ]}
        allLabel={t('anyCharacteristic')}
        onValueChange={trait => onUpdate({ trait: (trait as PlatformNetworksGridQuery['trait']) ?? 'all' })}
      />
      <FilterSelect
        label={t('containers')}
        value={query.attachment === 'all' ? undefined : query.attachment}
        options={[
          { value: 'attached', label: t('attached') },
          { value: 'unattached', label: t('unattached') }
        ]}
        allLabel={t('anyAttachment')}
        onValueChange={attachment =>
          onUpdate({ attachment: (attachment as PlatformNetworksGridQuery['attachment']) ?? 'all' })
        }
      />
    </>
  )
}

export const RuntimeVolumeFilters = ({
  page,
  query,
  onUpdate
}: {
  page: PlatformVolumesGridResult
  query: PlatformVolumesGridQuery
  onUpdate: (patch: Partial<PlatformVolumesGridQuery>) => void
}) => {
  const t = useTranslations('platform.filters.volumes')
  return (
    <>
      <HostFilter
        hosts={page.hosts}
        value={query.host}
        onUpdate={onUpdate}
      />
      <FilterSelect
        label={t('device')}
        searchable
        value={query.application}
        options={page.facets.applications.map(value => ({
          value,
          label: page.facets.applicationNames[value] ?? value
        }))}
        allLabel={t('anyDevice')}
        onValueChange={application => onUpdate({ application })}
      />
      <FilterSelect
        label={t('deviceStatus')}
        value={query.deviceStatus === 'removed' ? 'removed' : undefined}
        options={[{ value: 'removed', label: t('removed') }]}
        allLabel={t('anyStatus')}
        onValueChange={deviceStatus => onUpdate({ deviceStatus: deviceStatus === 'removed' ? 'removed' : 'all' })}
      />
      <FilterSelect
        label={t('driver')}
        value={query.driver}
        options={page.facets.drivers.map(value => ({ value }))}
        allLabel={t('anyDriver')}
        onValueChange={driver => onUpdate({ driver })}
      />
      <FilterSelect
        label={t('containers')}
        value={query.attachment === 'all' ? undefined : query.attachment}
        options={[
          { value: 'attached', label: t('attached') },
          { value: 'unattached', label: t('unattached') }
        ]}
        allLabel={t('anyMountState')}
        onValueChange={attachment =>
          onUpdate({ attachment: (attachment as PlatformVolumesGridQuery['attachment']) ?? 'all' })
        }
      />
    </>
  )
}
