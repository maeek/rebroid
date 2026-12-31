'use client'

import { useState } from 'react'
import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { CopyButton } from '@/components/ui/copy-button'
import { MutationButton } from '@/components/ui/mutation-button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useAction } from '@/hooks/use-action'
import { toast } from '@/hooks/use-toast'
import { getBff, sendBff } from '@/lib/http/bff'
import { virtualMachineRoute } from '@/shared/model/machines/virtual-machine-links'
import { SettingsField, SettingsSection } from '@/shared/ui/settings/settings-layout'
import type { GuestToolsChange, InsertGuestTools, MachineGuestTools } from '@rebroid/core/virtual-machines/guest-tools'

/** What Linux calls the agents, in every distribution. */
const linuxPackages = 'spice-vdagent qemu-guest-agent'

const guestToolsRoute = (hostId: string, uuid: string) => `${virtualMachineRoute(hostId, uuid)}/guest-tools`

const guestToolsQuery = (hostId: string, uuid: string, state: string) =>
  queryOptions({
    // A start or a stop can change which drives the machine has.
    queryKey: ['virtual-machines', 'guest-tools', hostId, uuid, state],
    queryFn: ({ signal }) => getBff<MachineGuestTools>(guestToolsRoute(hostId, uuid), signal)
  })

/**
 * The discs with drivers and agents that an administrator approved, for everyone who can see the machine. Without any
 * it shows to administrators only, who can add one.
 */
export const MachineGuestToolsSection = ({
  hostId,
  uuid,
  state,
  current,
  isAdmin
}: {
  hostId: string
  uuid: string
  state: string
  /** The host answers, so the disc can change. */
  current: boolean
  isAdmin: boolean
}) => {
  const t = useTranslations('virtualMachines.machine.guestTools')
  const queryClient = useQueryClient()
  const query = guestToolsQuery(hostId, uuid, state)
  const { data } = useQuery({ ...query, enabled: current })
  const [chosen, setChosen] = useState<string | null>(null)
  const [replacing, setReplacing] = useState(false)
  const { run, pending } = useAction()
  if (!data || (data.tools.length === 0 && !isAdmin)) return null

  const { tools, inserted, replacesDisc } = data
  const selected = tools.find(({ id }) => id === chosen) ?? tools.at(-1)
  const insertedName = tools.find(({ id }) => id === inserted?.id)?.name

  const change = (operation: () => Promise<GuestToolsChange>, done: { now: string; later: string }, failed: string) =>
    run(
      async () => {
        const { appliesAt } = await operation()
        toast({
          title: done.now,
          description: appliesAt === 'next-start' ? done.later : undefined,
          variant: 'success'
        })
        await queryClient.invalidateQueries({ queryKey: query.queryKey })
      },
      { failed }
    )
  const insert = async (replace: boolean) => {
    if (!selected) return
    const choice: InsertGuestTools = { id: selected.id, replace }
    await change(
      () => sendBff<GuestToolsChange>(guestToolsRoute(hostId, uuid), choice),
      { now: t('insertDone', { name: selected.name }), later: t('insertLater') },
      t('insertFailed')
    )
    setReplacing(false)
  }
  const eject = () =>
    change(
      () => sendBff<GuestToolsChange>(guestToolsRoute(hostId, uuid), {}, 'DELETE'),
      { now: t('ejectDone'), later: t('ejectLater') },
      t('ejectFailed')
    )

  const status = () => {
    if (tools.length === 0) return t('none')
    if (!inserted) return t('hint')
    return t(inserted.appliesAt === 'now' ? 'inserted' : 'insertedLater', { name: insertedName ?? '' })
  }

  return (
    <SettingsSection
      title={t('title')}
      description={t('description')}
    >
      <SettingsField
        label={t('disc')}
        description={status()}
      >
        <div className='flex min-w-0 flex-wrap items-center justify-end gap-2'>
          {!inserted && tools.length > 1 && selected ? (
            <Select
              value={selected.id}
              disabled={pending}
              onValueChange={setChosen}
            >
              <SelectTrigger
                aria-label={t('choose')}
                className='w-full sm:w-64'
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {tools.map(({ id, name }) => (
                  <SelectItem
                    key={id}
                    value={id}
                  >
                    {name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
          {inserted ? (
            <MutationButton
              size='sm'
              variant='secondary'
              pending={pending}
              disabled={!current}
              onClick={() => void eject()}
            >
              {t('eject')}
            </MutationButton>
          ) : null}
          {!inserted && selected ? (
            <MutationButton
              size='sm'
              variant='secondary'
              pending={pending}
              disabled={!current}
              onClick={() => (replacesDisc ? setReplacing(true) : void insert(false))}
            >
              {t('insert')}
            </MutationButton>
          ) : null}
        </div>
      </SettingsField>
      <SettingsField
        label={t('linux')}
        description={t('linuxDescription')}
      >
        <div className='flex min-w-0 items-center gap-2'>
          <code className='text-xs [overflow-wrap:anywhere]'>{linuxPackages}</code>
          <CopyButton
            iconOnly
            size='icon-sm'
            variant='ghost'
            value={linuxPackages}
            label={t('copyPackages')}
          />
        </div>
      </SettingsField>
      <ConfirmMutationDialog
        open={replacing}
        title={t('replaceTitle')}
        description={t('replaceDescription')}
        tone='warning'
        confirmLabel={t('replace')}
        pendingLabel={t('inserting')}
        pending={pending}
        onConfirm={() => void insert(true)}
        onOpenChange={setReplacing}
      />
    </SettingsSection>
  )
}
