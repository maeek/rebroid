'use client'

import { workspaceTemplateLimits } from '@rebroid/core/contracts/container-workspace-values'
import { IconUserCheck, IconUsersGroup } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { ChoiceTiles } from '@/components/ui/choice-tiles'
import { Input } from '@/components/ui/input'
import { NumberSliderField } from '@/components/ui/number-slider-field'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { useFormatters } from '@/lib/use-formatters'
import { displayNameLength } from '@/shared/model/input-limits'
import { GroupMembershipPicker } from '@/shared/ui/group-membership-picker'
import { MachineColorPicker } from '@/shared/ui/machine-icon/machine-color-picker'
import { SettingsBlock, SettingsField, SettingsSection } from '@/shared/ui/settings/settings-layout'
import { sizeLimits, sizeStep } from '../create/workspace-draft'
import { ImageField } from './image-field'
import { ServersSection } from './servers-section'
import { withImage } from './template-draft'
import type { EditorForm } from './editor-form'

const bytesPerMb = 1024 ** 2

const DetailsSection = ({ form }: { form: EditorForm }) => {
  const t = useTranslations('workspaceTemplates.editor')
  const tColor = useTranslations('sharedUi.machineColor')
  const { draft, catalog, errors, update } = form
  return (
    <SettingsSection title={t('details')}>
      <ImageField
        form={form}
        onChange={image => update(withImage(draft, image, catalog))}
      />
      <SettingsField
        wide
        required
        field='name'
        label={t('name')}
        error={errors.name}
      >
        <Input
          value={draft.name}
          maxLength={displayNameLength.max}
          required
          autoComplete='off'
          onChange={event => update({ name: event.target.value })}
        />
      </SettingsField>
      <SettingsField
        wide
        field='description'
        label={t('descriptionLabel')}
        error={errors.description}
      >
        <Textarea
          rows={2}
          value={draft.description}
          maxLength={workspaceTemplateLimits.description}
          placeholder={t('descriptionPlaceholder')}
          onChange={event => update({ description: event.target.value })}
        />
      </SettingsField>
      <SettingsField
        wide
        field='color'
        label={tColor('label')}
        description={t('colorDescription')}
        error={errors.color}
      >
        <MachineColorPicker
          name={draft.name}
          value={draft.color}
          onChange={color => update({ color })}
        />
      </SettingsField>
    </SettingsSection>
  )
}

const SizeSection = ({ form: { draft, catalog, errors, update } }: { form: EditorForm }) => {
  const t = useTranslations('workspaceTemplates.editor')
  const formatters = useFormatters()
  const limits = sizeLimits(catalog)
  return (
    <SettingsSection
      title={t('size')}
      description={t('sizeDescription', {
        memory: formatters.memorySize(catalog.limits.maxMemoryMb * bytesPerMb),
        cpus: catalog.limits.maxCpus
      })}
    >
      <SettingsField
        wide
        field='memoryGib'
        label={t('memory')}
        error={errors.memoryGib}
      >
        <NumberSliderField
          layout='side-by-side'
          rangeLabel={t('memory')}
          value={draft.memoryGib}
          min={limits.memoryGib.min}
          max={limits.memoryGib.max}
          step={sizeStep.memoryGib}
          inputSuffix='GiB'
          suffix=' GiB'
          onValueChange={memoryGib => update({ memoryGib })}
        />
      </SettingsField>
      <SettingsField
        wide
        field='cpus'
        label={t('cpus')}
        error={errors.cpus}
      >
        <NumberSliderField
          layout='side-by-side'
          rangeLabel={t('cpus')}
          value={draft.cpus}
          min={limits.cpus.min}
          max={limits.cpus.max}
          step={sizeStep.cpus}
          onValueChange={cpus => update({ cpus })}
        />
      </SettingsField>
    </SettingsSection>
  )
}

const ProfileSection = ({ form: { draft, update } }: { form: EditorForm }) => {
  const t = useTranslations('workspaceTemplates.editor')
  return (
    <SettingsSection
      title={t('home')}
      description={t('homeDescription')}
    >
      <SettingsField
        field='home'
        label={t('persistent')}
        description={t(`persistentDescription.${draft.home}`)}
      >
        <Switch
          checked={draft.home === 'kept'}
          onCheckedChange={kept => update({ home: kept ? 'kept' : 'temporary' })}
        />
      </SettingsField>
    </SettingsSection>
  )
}

const AccessSection = ({ form: { draft, groups, errors, update } }: { form: EditorForm }) => {
  const t = useTranslations('workspaceTemplates.editor')
  return (
    <SettingsSection title={t('access')}>
      <SettingsBlock>
        <ChoiceTiles
          label={t('accessLabel')}
          className='@min-[40rem]/settings-panel:grid-cols-2'
          value={draft.audience}
          onValueChange={audience => update({ audience })}
          options={(['everyone', 'groups'] as const).map(value => ({
            value,
            title: t(`audience.${value}.title`),
            detail: t(`audience.${value}.detail`),
            leading: value === 'everyone' ? <IconUsersGroup /> : <IconUserCheck />
          }))}
        />
      </SettingsBlock>
      {draft.audience === 'groups' ? (
        <SettingsField
          wide
          field='groupIds'
          label={t('groups')}
          description={draft.groupIds.length === 0 ? t('groupsNobody') : undefined}
          error={errors.groupIds}
        >
          <GroupMembershipPicker
            groups={[...groups]}
            selectedGroupIds={draft.groupIds}
            onChange={groupIds => update({ groupIds })}
          />
        </SettingsField>
      ) : null}
      <SettingsField
        field='enabled'
        label={t('enabled')}
        description={t('enabledDescription')}
      >
        <Switch
          checked={draft.enabled}
          onCheckedChange={enabled => update({ enabled })}
        />
      </SettingsField>
    </SettingsSection>
  )
}

/** What every template needs: the image, its size, what happens to files and who may use it. */
export const BasicSections = ({ form }: { form: EditorForm }) => (
  <>
    <DetailsSection form={form} />
    <SizeSection form={form} />
    <ServersSection form={form} />
    <ProfileSection form={form} />
    <AccessSection form={form} />
  </>
)
