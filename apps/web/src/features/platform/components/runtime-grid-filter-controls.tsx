'use client'

import { FormField } from '@/components/ui/form-field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import type {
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

const FilterSelect = ({
  label,
  value,
  options,
  allLabel,
  onValueChange,
  searchable = false
}: {
  searchable?: boolean
  label: string
  value?: string
  options: Array<{ value: string; label?: string }>
  allLabel: string
  onValueChange: (value: string | undefined) => void
}) => (
  <FormField
    label={label}
    layout='vertical'
  >
    {searchable ? (
      <SingleSelectCombobox
        value={value ?? all}
        options={[
          { value: all, label: allLabel },
          ...options.map(option => ({ value: option.value, label: option.label ?? option.value }))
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
          {options.map(option => (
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

export const RuntimeContainerFilters = ({
  page,
  query,
  onUpdate
}: {
  page: PlatformContainersGridResult
  query: PlatformContainersGridQuery
  onUpdate: (patch: Partial<PlatformContainersGridQuery>) => void
}) => (
  <>
    <FilterSelect
      label='State'
      value={query.state}
      options={page.facets.states.map(value => ({ value }))}
      allLabel='Any state'
      onValueChange={state => onUpdate({ state })}
    />
    <FilterSelect
      label='Application'
      searchable
      value={query.application}
      options={page.facets.applications.map(value => ({
        value,
        label: page.facets.applicationNames?.[value] ?? value
      }))}
      allLabel='Any application'
      onValueChange={application => onUpdate({ application })}
    />
    <FilterSelect
      label='Image'
      searchable
      value={query.image}
      options={page.facets.images.map(value => ({ value }))}
      allLabel='Any image'
      onValueChange={image => onUpdate({ image })}
    />
    <FilterSelect
      label='Network'
      searchable
      value={query.network}
      options={page.facets.networks.map(value => ({ value }))}
      allLabel='Any network'
      onValueChange={network => onUpdate({ network })}
    />
  </>
)

export const RuntimeImageFilters = ({
  page,
  query,
  onUpdate
}: {
  page: PlatformImagesGridResult
  query: PlatformImagesGridQuery
  onUpdate: (patch: Partial<PlatformImagesGridQuery>) => void
}) => (
  <>
    <FilterSelect
      label='Usage'
      value={query.usage === 'all' ? undefined : query.usage}
      options={[
        { value: 'in-use', label: 'In use' },
        { value: 'unused', label: 'Unused' },
        { value: 'unknown', label: 'Unknown' }
      ]}
      allLabel='Any usage'
      onValueChange={usage => onUpdate({ usage: (usage as PlatformImagesGridQuery['usage']) ?? 'all' })}
    />
    <FilterSelect
      label='Runtime kind'
      value={query.runtimeKind === 'all' ? undefined : query.runtimeKind}
      options={[
        { value: 'redroid', label: 'Redroid' },
        { value: 'generic', label: 'Generic' }
      ]}
      allLabel='Any runtime'
      onValueChange={runtimeKind =>
        onUpdate({ runtimeKind: (runtimeKind as PlatformImagesGridQuery['runtimeKind']) ?? 'all' })
      }
    />
    <FilterSelect
      label='Android version'
      value={query.androidVersion}
      options={page.facets.androidVersions.map(value => ({ value }))}
      allLabel='Any version'
      onValueChange={androidVersion => onUpdate({ androidVersion })}
    />
    <FilterSelect
      label='Architecture'
      value={query.architecture}
      options={page.facets.architectures.map(value => ({ value }))}
      allLabel='Any architecture'
      onValueChange={architecture => onUpdate({ architecture })}
    />
    <FilterSelect
      label='Google services'
      value={query.gmsMode === 'all' ? undefined : query.gmsMode}
      options={[
        { value: 'none', label: 'None' },
        { value: 'microg', label: 'microG' },
        { value: 'gapps', label: 'Google Play' }
      ]}
      allLabel='Any mode'
      onValueChange={gmsMode => onUpdate({ gmsMode: (gmsMode as PlatformImagesGridQuery['gmsMode']) ?? 'all' })}
    />
  </>
)

export const RuntimeNetworkFilters = ({
  page,
  query,
  onUpdate
}: {
  page: PlatformNetworksGridResult
  query: PlatformNetworksGridQuery
  onUpdate: (patch: Partial<PlatformNetworksGridQuery>) => void
}) => (
  <>
    <FilterSelect
      label='Driver'
      value={query.driver}
      options={page.facets.drivers.map(value => ({ value }))}
      allLabel='Any driver'
      onValueChange={driver => onUpdate({ driver })}
    />
    <FilterSelect
      label='Docker scope'
      value={query.dockerScope}
      options={page.facets.scopes.map(value => ({ value }))}
      allLabel='Any scope'
      onValueChange={dockerScope => onUpdate({ dockerScope })}
    />
    <FilterSelect
      label='Characteristic'
      value={query.trait === 'all' ? undefined : query.trait}
      options={[
        { value: 'internal', label: 'Internal' },
        { value: 'attachable', label: 'Attachable' },
        { value: 'ingress', label: 'Ingress' }
      ]}
      allLabel='Any characteristic'
      onValueChange={trait => onUpdate({ trait: (trait as PlatformNetworksGridQuery['trait']) ?? 'all' })}
    />
    <FilterSelect
      label='Containers'
      value={query.attachment === 'all' ? undefined : query.attachment}
      options={[
        { value: 'attached', label: 'Has containers' },
        { value: 'unattached', label: 'No containers' }
      ]}
      allLabel='Any attachment state'
      onValueChange={attachment =>
        onUpdate({ attachment: (attachment as PlatformNetworksGridQuery['attachment']) ?? 'all' })
      }
    />
  </>
)

export const RuntimeVolumeFilters = ({
  page,
  query,
  onUpdate
}: {
  page: PlatformVolumesGridResult
  query: PlatformVolumesGridQuery
  onUpdate: (patch: Partial<PlatformVolumesGridQuery>) => void
}) => (
  <>
    <FilterSelect
      label='Device'
      searchable
      value={query.application}
      options={page.facets.applications.map(value => ({
        value,
        label: page.facets.applicationNames[value] ?? value
      }))}
      allLabel='Any device'
      onValueChange={application => onUpdate({ application })}
    />
    <FilterSelect
      label='Device status'
      value={query.deviceStatus === 'removed' ? 'removed' : undefined}
      options={[{ value: 'removed', label: 'Removed' }]}
      allLabel='Any status'
      onValueChange={deviceStatus => onUpdate({ deviceStatus: deviceStatus === 'removed' ? 'removed' : 'all' })}
    />
    <FilterSelect
      label='Driver'
      value={query.driver}
      options={page.facets.drivers.map(value => ({ value }))}
      allLabel='Any driver'
      onValueChange={driver => onUpdate({ driver })}
    />
    <FilterSelect
      label='Containers'
      value={query.attachment === 'all' ? undefined : query.attachment}
      options={[
        { value: 'attached', label: 'Mounted' },
        { value: 'unattached', label: 'Not mounted' }
      ]}
      allLabel='Any mount state'
      onValueChange={attachment =>
        onUpdate({ attachment: (attachment as PlatformVolumesGridQuery['attachment']) ?? 'all' })
      }
    />
  </>
)
