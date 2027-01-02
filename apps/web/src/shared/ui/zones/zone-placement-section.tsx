'use client'

import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { FormField } from '@/components/ui/form-field'
import { Notice } from '@/components/ui/notice'
import { useAction } from '@/hooks/use-action'
import { toast } from '@/hooks/use-toast'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { hasOwnZones, placedInZones, zoneIdsOf, zoneLosses } from '@/shared/model/zones/zone-access'
import { DataGridTags } from '@/shared/ui/data-grid/data-grid-cells'
import { SettingsItem, SettingsSection } from '@/shared/ui/settings/settings-layout'
import { useZoneDirectory, zoneDirectoryQueryKey } from './use-zone-directory'
import { ZoneLosses } from './zone-losses'
import { ZonesSelect } from './zones-select'
import type { ActionResult } from '@/shared/actions/action-result'
import type { ZoneDirectory, ZoneMemberKind } from '@/shared/contracts/zones'

type Member = {
  kind: ZoneMemberKind
  memberId: string
  name: string
  /** The server action that saves the choice. */
  place: (input: { kind: ZoneMemberKind; memberId: string; zoneIds: string[] }) => Promise<ActionResult<unknown>>
}

const ZonePlacementForm = ({
  kind,
  memberId,
  name,
  place,
  directory: { zones, hosts, people },
  onClose
}: Member & { directory: ZoneDirectory; onClose: () => void }) => {
  const t = useTranslations('zones')
  const queryClient = useQueryClient()
  const { run, pending, failure } = useAction()
  const [zoneIds, setZoneIds] = useState(() => zoneIdsOf(zones, kind, memberId))
  const losses = zoneLosses(zones, placedInZones(zones, kind, memberId, zoneIds), people)
  const save = () =>
    run(async () => {
      unwrapActionResult(await place({ kind, memberId, zoneIds }))
      await queryClient.invalidateQueries({ queryKey: zoneDirectoryQueryKey })
      toast({ title: t('placement.saved'), variant: 'success' })
      onClose()
    })
  return (
    <form
      className='grid min-w-0 gap-4'
      onSubmit={event => {
        event.preventDefault()
        void save()
      }}
    >
      <DialogHeader>
        <DialogTitle className='min-w-0 pe-8 [overflow-wrap:anywhere]'>{t('placement.title', { name })}</DialogTitle>
        <DialogDescription>{t(`placement.about.${kind}`)}</DialogDescription>
      </DialogHeader>
      <FormField
        layout='vertical'
        label={t('title')}
      >
        <ZonesSelect
          zones={zones}
          value={zoneIds}
          disabled={pending}
          onChange={setZoneIds}
        />
      </FormField>
      {losses.length > 0 ? (
        <Notice
          tone='warning'
          title={t('losses.title')}
          description={t('losses.description')}
        />
      ) : null}
      {losses.length > 0 ? (
        <ZoneLosses
          losses={losses}
          hosts={hosts}
        />
      ) : null}
      {failure ? (
        <Notice
          tone='danger'
          title={failure.details?.message ?? failure.message}
          requestId={failure.requestId}
        />
      ) : null}
      <DialogActions
        onCancel={onClose}
        cancelDisabled={pending}
        pending={pending}
        pendingLabel={t('saving')}
        submitLabel={t('save')}
      />
    </form>
  )
}

/**
 * The zones of an agent, an account or a group, on its own page. It saves by itself, beside the form of the page. It
 * is not there while the zone that everybody is in is the only one.
 */
export const ZonePlacementSection = (member: Member) => {
  const { kind, memberId } = member
  const t = useTranslations('zones')
  const directory = useZoneDirectory()
  const [editing, setEditing] = useState(false)
  if (!directory || !hasOwnZones(directory.zones)) return null

  const { zones, people } = directory
  const own = zoneIdsOf(zones, kind, memberId)
  const groupIds = kind === 'users' ? (people.find(({ id }) => id === memberId)?.groupIds ?? []) : []
  // An account also has the zones of its groups, and everybody has those for everyone.
  const inherited =
    kind === 'hosts'
      ? []
      : zones.filter(
          zone => !own.includes(zone.id) && (zone.everyone || zone.groupIds.some(id => groupIds.includes(id)))
        )
  return (
    <SettingsSection
      title={t('title')}
      description={t(`placement.about.${kind}`)}
    >
      <SettingsItem
        title={
          own.length > 0 ? (
            <DataGridTags
              max={6}
              className='flex-wrap'
              items={zones.filter(({ id }) => own.includes(id)).map(({ id, name }) => ({ key: id, label: name }))}
            />
          ) : (
            t(`placement.none.${kind}`)
          )
        }
        description={
          inherited.length > 0
            ? t('placement.inherited', { zones: inherited.map(({ name }) => name).join(', ') })
            : undefined
        }
      >
        <Button
          type='button'
          variant='secondary'
          size='sm'
          onClick={() => setEditing(true)}
        >
          {t('placement.change')}
        </Button>
      </SettingsItem>
      <Dialog
        open={editing}
        onOpenChange={setEditing}
      >
        <DialogContent>
          <ZonePlacementForm
            {...member}
            directory={directory}
            onClose={() => setEditing(false)}
          />
        </DialogContent>
      </Dialog>
    </SettingsSection>
  )
}
