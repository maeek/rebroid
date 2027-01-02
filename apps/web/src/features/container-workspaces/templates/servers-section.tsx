'use client'

import { localHostId } from '@rebroid/core/contracts/host-values'
import { useTranslations } from 'next-intl'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Skeleton } from '@/components/ui/skeleton'
import { useFormatters } from '@/lib/use-formatters'
import { useHostCount, useLocalHostName } from '@/shared/model/hosts/host-colors-context'
import { hasOwnZones } from '@/shared/model/zones/zone-access'
import { HostChecklist } from '@/shared/ui/host-checklist'
import { SettingsBlock, SettingsField, SettingsSection } from '@/shared/ui/settings/settings-layout'
import { useZoneDirectory } from '@/shared/ui/zones/use-zone-directory'
import type { EditorForm, TemplateOptions } from './editor-form'

const bytesPerMb = 1024 ** 2
type Server = NonNullable<TemplateOptions['servers']>[number]

/** How a server is, behind its name: what keeps containers from starting there, or the memory it has left. */
const useServerNote = () => {
  const t = useTranslations('workspaceTemplates.editor.servers')
  const formatters = useFormatters()
  return ({ state, problem, freeMemoryMb }: Server) => {
    if (state !== 'ready') return t(`state.${state === 'removed' ? 'away' : state}`)
    if (problem) return t(problem.code === 'workspace_needs_firewall' ? 'state.firewall' : 'state.problem')
    return freeMemoryMb === null ? null : t('memoryFree', { memory: formatters.memorySize(freeMemoryMb * bytesPerMb) })
  }
}

/** The name of a server, also of one that the template names and that is gone. */
export const useServerName = (servers: TemplateOptions['servers']) => {
  const t = useTranslations('workspaceTemplates.editor.servers')
  const localName = useLocalHostName()
  return (id: string) => {
    const name = servers?.find(server => server.id === id)?.name
    if (id === localHostId) return name ?? localName ?? t('local')
    return name ?? t('gone')
  }
}

/** Where the containers of a template run. Left out while Rebroid's own server is all there is. */
export const ServersSection = ({ form: { draft, servers, errors, update } }: { form: EditorForm }) => {
  const t = useTranslations('workspaceTemplates.editor.servers')
  const nameOf = useServerName(servers)
  const noteOf = useServerNote()
  const hostCount = useHostCount()
  const zones = useZoneDirectory()?.zones
  const chosen = draft.servers
  const isDefault = chosen === null || (chosen.length === 1 && chosen[0] === localHostId)
  const listed = servers ?? []
  const few = servers ? servers.length < 2 : hostCount < 2
  if (few && isDefault) return null
  const gone = (chosen ?? []).filter(id => !listed.some(server => server.id === id))
  const choices = [
    ...listed.map(server => ({ id: server.id, name: nameOf(server.id), note: noteOf(server) })),
    ...gone.map(id => ({ id, name: nameOf(id) }))
  ]
  return (
    <SettingsSection
      title={t('title')}
      description={t(draft.home === 'kept' ? 'description.kept' : 'description.temporary')}
    >
      <SettingsField
        wide
        field='servers'
        label={t('label')}
        description={zones && hasOwnZones(zones) ? t('zones') : undefined}
        error={errors.servers}
      >
        <SegmentedControl
          aria-label={t('label')}
          value={chosen ? 'chosen' : 'any'}
          options={[
            { value: 'any', label: t('any') },
            { value: 'chosen', label: t('chosen') }
          ]}
          onValueChange={next => update({ servers: next === 'any' ? null : listed.map(({ id }) => id) })}
        />
      </SettingsField>
      {chosen ? (
        <SettingsBlock>
          {servers === undefined ? (
            <Skeleton className='h-18 rounded-control' />
          ) : (
            <HostChecklist
              label={t('chosen')}
              hosts={choices}
              chosen={chosen}
              onChange={next => update({ servers: next })}
            />
          )}
        </SettingsBlock>
      ) : null}
    </SettingsSection>
  )
}
