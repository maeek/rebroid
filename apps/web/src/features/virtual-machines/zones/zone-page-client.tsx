'use client'

import { useState, type ReactNode } from 'react'
import { defaultZoneId, zoneLimits } from '@rebroid/core/contracts/zone-values'
import { IconUserCheck, IconUsersGroup } from '@tabler/icons-react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ChoiceTiles } from '@/components/ui/choice-tiles'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { FieldChangesProvider } from '@/components/ui/field-changes'
import { FormLoadingBoundary } from '@/components/ui/form-loading-boundary'
import { Input } from '@/components/ui/input'
import { MultiSelectCombobox } from '@/components/ui/multi-select-combobox'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { updateZoneAction } from '@/server/orchestrator/zones/actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { zoneLosses } from '@/shared/model/zones/zone-access'
import { pagePath } from '@/shared/navigation/path'
import { DataGridStatus } from '@/shared/ui/data-grid/data-grid-cells'
import { GroupMembershipPicker } from '@/shared/ui/group-membership-picker'
import { MachineActionsMenu } from '@/shared/ui/machine-actions/machine-action-menus'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { PageTitleSkeleton } from '@/shared/ui/page/page-title-skeleton'
import { ResourceTile } from '@/shared/ui/resource-tile/resource-tile'
import {
  SettingsBlock,
  SettingsField,
  SettingsItem,
  SettingsSection,
  SettingsSections
} from '@/shared/ui/settings/settings-layout'
import { UnsavedChanges } from '@/shared/ui/settings/unsaved-changes'
import { useSavedDraft } from '@/shared/ui/settings/use-saved-draft'
import { ZoneLosses } from '@/shared/ui/zones/zone-losses'
import { useZoneActions, useZonesRefresh, type ZoneActions } from './use-zone-actions'
import type { Zone, ZoneDirectory } from '@/shared/contracts/zones'

const emptyZone: Zone = {
  id: '',
  name: '',
  enabled: true,
  hostIds: [],
  everyone: false,
  userIds: [],
  groupIds: []
}
const emptyDirectory: ZoneDirectory = { zones: [], hosts: [], people: [], groups: [] }

const draftOf = ({ id: _id, ...draft }: Zone) => draft

const ZoneForm = ({
  zone,
  directory,
  actions
}: {
  /** Missing before the server has answered. */
  zone?: Zone
  directory: ZoneDirectory
  actions: ZoneActions
}) => {
  const t = useTranslations('zones')
  const refresh = useZonesRefresh()
  const [confirming, setConfirming] = useState(false)
  const form = useSavedDraft({
    saved: zone ?? emptyZone,
    toDraft: draftOf,
    save: async (draft, saved) => {
      if (!zone) return saved
      const updated = unwrapActionResult(await updateZoneAction({ id: zone.id, ...draft, name: draft.name.trim() }))
      refresh()
      return updated
    },
    failed: t('toasts.saveFailed'),
    loading: !zone
  })
  const { draft, change, disabled } = form
  const losses = zone
    ? zoneLosses(
        directory.zones,
        directory.zones.map(each => (each.id === zone.id ? { ...each, ...draft } : each)),
        directory.people
      )
    : []
  const ready = draft.name.trim() !== ''

  const sections: ReactNode = (
    <SettingsSections>
      <SettingsSection title={t('sections.zone')}>
        <SettingsField
          wide
          required
          field='name'
          label={t('fields.name')}
        >
          <Input
            name='name'
            required
            maxLength={zoneLimits.name}
            autoComplete='off'
            disabled={disabled}
            value={draft.name}
            onChange={event => change({ name: event.target.value })}
          />
        </SettingsField>
        <SettingsField
          field='enabled'
          label={t('fields.enabled')}
          description={t('fields.enabledDescription')}
        >
          <Switch
            checked={draft.enabled}
            disabled={disabled}
            onCheckedChange={enabled => change({ enabled })}
          />
        </SettingsField>
      </SettingsSection>
      <SettingsSection
        title={t('columns.agents')}
        description={t('sections.agentsDescription')}
      >
        <SettingsField
          wide
          field='hostIds'
          label={t('columns.agents')}
          description={draft.hostIds.length === 0 ? t('noAgents') : undefined}
        >
          <MultiSelectCombobox
            disabled={disabled}
            value={draft.hostIds}
            options={directory.hosts.map(({ id, name }) => ({ value: id, label: name }))}
            placeholder={t('chooseAgents')}
            onValueChange={hostIds => change({ hostIds })}
          />
        </SettingsField>
      </SettingsSection>
      <SettingsSection
        title={t('columns.people')}
        description={t('sections.peopleDescription')}
      >
        <SettingsBlock>
          <ChoiceTiles
            label={t('columns.people')}
            className='@min-[40rem]/settings-panel:grid-cols-2'
            disabled={disabled}
            value={draft.everyone ? 'everyone' : 'chosen'}
            onValueChange={audience => change({ everyone: audience === 'everyone' })}
            options={(['everyone', 'chosen'] as const).map(value => ({
              value,
              title: t(`audience.${value}.title`),
              detail: t(`audience.${value}.detail`),
              leading: value === 'everyone' ? <IconUsersGroup /> : <IconUserCheck />
            }))}
          />
        </SettingsBlock>
        {draft.everyone ? null : (
          <>
            <SettingsField
              wide
              field='groupIds'
              label={t('fields.groups')}
            >
              <GroupMembershipPicker
                groups={directory.groups}
                selectedGroupIds={draft.groupIds}
                disabled={disabled}
                onChange={groupIds => change({ groupIds })}
              />
            </SettingsField>
            <SettingsField
              wide
              field='userIds'
              label={t('fields.users')}
            >
              <MultiSelectCombobox
                disabled={disabled}
                value={draft.userIds}
                options={directory.people.map(({ id, name, username }) => ({
                  value: id,
                  label: name,
                  ...(name !== username && { description: username })
                }))}
                placeholder={t('chooseUsers')}
                onValueChange={userIds => change({ userIds })}
              />
            </SettingsField>
          </>
        )}
      </SettingsSection>
      {zone && zone.id !== defaultZoneId ? (
        <SettingsSection
          title={t('delete.section')}
          tone='danger'
        >
          <SettingsItem
            title={t('actions.delete')}
            description={t('delete.description')}
          >
            <Button
              type='button'
              variant='danger'
              size='sm'
              disabled={actions.pending}
              onClick={() => actions.askDelete(zone)}
            >
              {t('actions.delete')}
            </Button>
          </SettingsItem>
        </SettingsSection>
      ) : null}
    </SettingsSections>
  )
  if (!zone) return <FormLoadingBoundary>{sections}</FormLoadingBoundary>
  return (
    <FieldChangesProvider {...form.fieldChanges}>
      {sections}
      <UnsavedChanges
        {...form.bar}
        saveDisabled={!ready}
        onSave={() => {
          if (losses.length > 0) setConfirming(true)
          else void form.save()
        }}
      />
      <ConfirmMutationDialog
        open={confirming}
        tone='warning'
        title={t('confirm.save.title', { name: zone.name })}
        description={t('losses.before')}
        confirmLabel={t('confirm.save.action')}
        pending={form.pending}
        pendingLabel={t('saving')}
        onConfirm={() => void form.save().then(() => setConfirming(false))}
        onOpenChange={setConfirming}
      >
        <ZoneLosses
          losses={losses}
          hosts={directory.hosts}
        />
      </ConfirmMutationDialog>
    </FieldChangesProvider>
  )
}

/** One zone: its name, its agents and who is in it. Without a zone it is the page before the server has answered. */
export const ZonePageClient = ({ zoneId, directory }: { zoneId?: string; directory?: ZoneDirectory }) => {
  const t = useTranslations('zones')
  const router = useRouter()
  const actions = useZoneActions({ directory, onDeleted: () => router.replace(pagePath('/admin/hosts/zones')) })
  const zone = directory?.zones.find(({ id }) => id === zoneId)
  return (
    <StandardPage className='gap-2'>
      <PageHeader
        page='/admin/hosts/zones/[zoneId]'
        resource={zone?.name}
        title={zone?.name ?? <PageTitleSkeleton />}
        leading={
          <ResourceTile
            type='zone'
            size='page'
          />
        }
        badges={
          zone ? (
            <DataGridStatus tone={zone.enabled ? 'success' : 'neutral'}>
              {t(zone.enabled ? 'state.enabled' : 'state.disabled')}
            </DataGridStatus>
          ) : (
            <Skeleton className='h-4 w-20' />
          )
        }
        actions={
          zone ? (
            <MachineActionsMenu
              name={zone.name}
              groups={actions.groupsFor(zone)}
            />
          ) : undefined
        }
      />
      <PageContent>
        <ZoneForm
          key={zone ? zone.id : 'loading'}
          zone={zone}
          directory={directory ?? emptyDirectory}
          actions={actions}
        />
      </PageContent>
      {actions.dialogs}
    </StandardPage>
  )
}
