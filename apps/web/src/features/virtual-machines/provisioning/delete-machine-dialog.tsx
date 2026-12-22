'use client'

import { useId, useState } from 'react'
import { IconDisc, IconDots, IconTrash } from '@tabler/icons-react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { DialogHeader } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle,
  useResponsiveDialogMode
} from '@/components/ui/responsive-dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { formatBytes } from '@/lib/format-bytes'
import { getBff } from '@/lib/http/bff'
import { forceOffVirtualMachine } from '@/lib/http/force-off-virtual-machine'
import { cn } from '@/lib/utils'
import { deleteVirtualMachineAction } from '@/server/orchestrator/virtual-machines/actions/provisioning-actions'
import { ActionResultError, type ActionError } from '@/shared/actions/action-result'
import { orchestratorErrorMessageKey } from '@/shared/model/failures/orchestrator-error'
import { isVirtualMachineOff } from '@/shared/model/machines/virtual-machine-power-actions'
import { virtualMachineListQueryKey } from '@/shared/model/virtual-machines/query-keys'
import { pagePath } from '@/shared/navigation/path'
import { virtualMachineRoute } from '../console/use-console-info'
import { volumeKey } from './recipe-draft'
import type {
  VirtualMachineRemovalDisk,
  VirtualMachineRemovalPlan,
  VirtualMachineSummary
} from '@/shared/contracts/virtual-machines'
import type { Route } from 'next'

type Machine = Pick<VirtualMachineSummary, 'hostId' | 'uuid' | 'name' | 'displayName' | 'state'>

const Body = ({ children }: { children: React.ReactNode }) => {
  const mode = useResponsiveDialogMode()
  return <div className={cn('grid gap-4', mode === 'drawer' && 'min-h-0 overflow-y-auto px-5 pb-5')}>{children}</div>
}

const keyOf = (disk: VirtualMachineRemovalDisk) =>
  disk.volume ? volumeKey(disk.volume.poolUuid, disk.volume.name) : null

const DiskRow = ({
  disk,
  checked,
  onCheckedChange
}: {
  disk: VirtualMachineRemovalDisk
  checked: boolean
  onCheckedChange: (checked: boolean) => void
}) => {
  const t = useTranslations('virtualMachines.delete')
  const locale = useLocale()
  const id = useId()
  const disabled = !disk.deletable
  let note: string | null = null
  if (!disk.volume) note = t('noVolume')
  else if (disk.sharedWith.length > 0) note = t('sharedWith', { names: disk.sharedWith.join(', ') })
  else if (!disk.deletable) note = t('notDeletable')
  const name = disk.volume?.name ?? disk.source ?? disk.target
  return (
    <li>
      <label
        htmlFor={id}
        className={cn(
          'flex min-w-0 items-start gap-3 rounded-control px-3 py-2.5',
          disabled ? 'opacity-60' : 'cursor-pointer hover:bg-control-hover'
        )}
      >
        <Checkbox
          id={id}
          checked={checked}
          disabled={disabled}
          onCheckedChange={next => onCheckedChange(next === true)}
          className='mt-0.5'
        />
        <span className='grid min-w-0 flex-1 gap-0.5'>
          <span className='flex min-w-0 items-center gap-2 text-sm'>
            {disk.device === 'cdrom' ? (
              <IconDisc
                aria-hidden
                className='size-4 shrink-0 text-foreground-muted'
              />
            ) : null}
            <span className='truncate font-medium'>{name}</span>
            <span className='shrink-0 font-mono text-xs text-foreground-muted'>{disk.target}</span>
          </span>
          <span className='truncate text-xs text-foreground-muted'>
            {[
              disk.device === 'cdrom' ? t('cdrom') : null,
              disk.volume
                ? `${disk.volume.poolName} · ${formatBytes(disk.volume.capacityBytes, { precision: 'compact', locale })}`
                : null,
              note
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </span>
      </label>
    </li>
  )
}

/**
 * Deletes a machine: its definition, snapshot metadata and saved state, then the disks ticked here. Disks only this
 * machine uses start ticked; installation images and disks other machines use do not.
 */
const DeleteMachineDialog = ({
  machine,
  open,
  onOpenChange,
  afterDelete = pagePath('/machines')
}: {
  machine: Machine
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Where to go once the machine is gone. */
  afterDelete?: Route
}) => {
  const t = useTranslations('virtualMachines.delete')
  const tForceOff = useTranslations('virtualMachines.confirm.force-off')
  const router = useRouter()
  const queryClient = useQueryClient()
  const failureText = useFailureText()
  const [selected, setSelected] = useState<Set<string> | null>(null)
  const [forceOff, setForceOff] = useState(false)
  const forceOffId = useId()
  const [pending, setPending] = useState(false)
  const [turningOff, setTurningOff] = useState(false)
  const [failure, setFailure] = useState<ActionError | null>(null)
  const plan = useQuery({
    queryKey: ['virtual-machines', 'removal', machine.hostId, machine.uuid],
    queryFn: ({ signal }) =>
      getBff<VirtualMachineRemovalPlan>(`${virtualMachineRoute(machine.hostId, machine.uuid)}/removal`, signal),
    enabled: open,
    retry: false,
    staleTime: 0
  })
  const disks = plan.data?.disks ?? []
  const chosen = selected ?? new Set(disks.filter(disk => disk.suggested).flatMap(disk => keyOf(disk) ?? []))
  const running = !isVirtualMachineOff(machine.state)
  // A change of the machine that hangs keeps its disks from being read, until the machine is off.
  const isBlocked =
    running &&
    plan.error instanceof ActionResultError &&
    plan.error.failure.messageKey === orchestratorErrorMessageKey('host_busy')
  const label = machine.displayName ?? machine.name

  const remove = async () => {
    if (pending || !plan.data || (running && !forceOff)) return
    setPending(true)
    setFailure(null)
    try {
      const volumes = disks.flatMap(disk => {
        const key = keyOf(disk)
        return disk.volume && key && chosen.has(key)
          ? [{ poolUuid: disk.volume.poolUuid, volume: disk.volume.name }]
          : []
      })
      const result = await deleteVirtualMachineAction(machine.hostId, machine.uuid, { volumes, forceOff })
      if (!result.ok) {
        setFailure(result.error)
        return
      }
      await queryClient.invalidateQueries({ queryKey: virtualMachineListQueryKey })
      const { failed } = result.data
      if (failed.length > 0) {
        toast({
          title: t('partial', { name: label, count: failed.length, names: failed.map(item => item.volume).join(', ') }),
          variant: 'warning'
        })
      } else toast({ title: t('done', { name: label }), variant: 'success' })
      onOpenChange(false)
      router.push(afterDelete)
    } finally {
      setPending(false)
    }
  }

  const forceOffNow = async () => {
    setTurningOff(true)
    setFailure(null)
    try {
      const result = await forceOffVirtualMachine(machine.hostId, machine.uuid)
      if (!result.ok) {
        setFailure(result.error)
        return
      }
      await queryClient.invalidateQueries({ queryKey: virtualMachineListQueryKey })
      await plan.refetch()
    } finally {
      setTurningOff(false)
    }
  }

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={next => {
        if (!pending) onOpenChange(next)
      }}
      onOpenChangeComplete={next => {
        if (next) return
        setSelected(null)
        setForceOff(false)
        setFailure(null)
      }}
    >
      <ResponsiveDialogContent
        dialogClassName='sm:max-w-lg'
        drawerClassName='max-h-[92dvh]'
      >
        <Body>
          <DialogHeader>
            <ResponsiveDialogTitle className='pe-8'>{t('title', { name: label })}</ResponsiveDialogTitle>
            <ResponsiveDialogDescription>{t('description')}</ResponsiveDialogDescription>
          </DialogHeader>
          <section
            aria-labelledby='delete-machine-disks'
            className='grid gap-2'
          >
            <div className='grid gap-0.5'>
              <h3
                id='delete-machine-disks'
                className='text-sm font-medium'
              >
                {t('disks')}
              </h3>
              <p className='text-xs text-foreground-muted'>{t('disksDescription')}</p>
            </div>
            {plan.isPending ? (
              <div
                aria-label={t('loading')}
                className='grid gap-2'
              >
                <Skeleton className='h-12 rounded-control' />
                <Skeleton className='h-12 rounded-control' />
              </div>
            ) : null}
            {plan.isError ? (
              <Notice
                tone='danger'
                title={failureText.message(plan.error)}
                description={isBlocked ? t('forceOffDescription') : undefined}
                actions={
                  isBlocked ? (
                    <MutationButton
                      type='button'
                      size='sm'
                      variant='secondary'
                      pending={turningOff}
                      pendingLabel={t('forceOffPending')}
                      onClick={() => void forceOffNow()}
                    >
                      {tForceOff('confirm')}
                    </MutationButton>
                  ) : undefined
                }
                retry={{ onRetry: () => void plan.refetch() }}
              />
            ) : null}
            {plan.data && disks.length === 0 ? <p className='text-sm text-foreground-muted'>{t('noDisks')}</p> : null}
            {disks.length > 0 ? (
              <ul className='-mx-3 grid'>
                {disks.map(disk => {
                  const key = keyOf(disk)
                  return (
                    <DiskRow
                      key={disk.target}
                      disk={disk}
                      checked={key !== null && chosen.has(key)}
                      onCheckedChange={checked => {
                        if (!key) return
                        const next = new Set(chosen)
                        if (checked) next.add(key)
                        else next.delete(key)
                        setSelected(next)
                      }}
                    />
                  )
                })}
              </ul>
            ) : null}
          </section>
          {running ? (
            <Notice
              tone='warning'
              title={t('running')}
            >
              <label
                htmlFor={forceOffId}
                className='mt-2 flex cursor-pointer items-start gap-3'
              >
                <Checkbox
                  id={forceOffId}
                  checked={forceOff}
                  onCheckedChange={next => setForceOff(next === true)}
                  className='mt-0.5'
                />
                <span className='grid gap-0.5'>
                  <span className='text-sm font-medium'>{t('forceOff')}</span>
                  <span className='text-xs text-foreground-muted'>{t('forceOffDescription')}</span>
                </span>
              </label>
            </Notice>
          ) : null}
          {failure ? (
            <Notice
              tone='danger'
              title={failureText.message(new ActionResultError(failure))}
              requestId={failure.requestId}
            />
          ) : null}
          <DialogActions
            submitLabel={t('confirm')}
            submitVariant='danger'
            pending={pending}
            pendingLabel={t('pending')}
            disabled={!plan.data || (running && !forceOff)}
            onSubmit={() => void remove()}
          />
        </Body>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}

/** Less frequent machine actions, kept out of the power menu: for now, deleting the machine. */
export const MachineMoreMenu = ({
  machine,
  canDelete,
  afterDelete
}: {
  machine: Machine
  canDelete: boolean
  afterDelete?: Route
}) => {
  const t = useTranslations('virtualMachines')
  const [deleting, setDeleting] = useState(false)
  if (!canDelete) return null
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            size='icon-md'
            variant='secondary'
            aria-label={t('machine.header.moreActions')}
            title={t('machine.header.moreActions')}
          >
            <IconDots
              aria-hidden
              className='size-4'
            />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align='end'>
          <DropdownMenuItem
            className='text-danger focus:text-danger'
            onClick={() => setDeleting(true)}
          >
            <IconTrash className='size-4' />
            {t('delete.action')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <DeleteMachineDialog
        machine={machine}
        open={deleting}
        onOpenChange={setDeleting}
        afterDelete={afterDelete}
      />
    </>
  )
}
