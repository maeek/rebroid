'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { useAction } from '@/hooks/use-action'
import { toast } from '@/hooks/use-toast'
import {
  deleteAlertDestinationAction,
  saveAlertDestinationAction,
  testAlertDestinationAction
} from '@/server/orchestrator/alerts/actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { DestinationDialog } from './destination-dialog'
import { useDeliveryProblem } from './destination-text'
import { DestinationsGrid } from './destinations-grid'
import type { AlertDestination } from '@/shared/contracts/alerts'

type Change = (list: AlertDestination[]) => AlertDestination[]

const stored =
  (saved: AlertDestination): Change =>
  list =>
    list.some(({ id }) => id === saved.id)
      ? list.map(destination => (destination.id === saved.id ? saved : destination))
      : [...list, saved]

const RemoveDialog = ({
  destination,
  onClose,
  onRemoved
}: {
  destination: AlertDestination | null
  onClose: () => void
  onRemoved: (id: string) => void
}) => {
  const t = useTranslations('alerts.destinations.remove')
  const { run, pending, failure, clearFailure } = useAction()
  const close = () => {
    clearFailure()
    onClose()
  }
  const remove = ({ id, name }: AlertDestination) =>
    run(async () => {
      unwrapActionResult(await deleteAlertDestinationAction(id))
      onRemoved(id)
      close()
      toast({ title: t('done', { name }), variant: 'success' })
    })
  return (
    <ConfirmMutationDialog
      open={destination !== null}
      title={t('title', { name: destination?.name ?? '' })}
      description={t('description')}
      confirmLabel={t('confirm')}
      pendingLabel={t('pending')}
      pending={pending}
      error={failure?.message}
      onConfirm={() => {
        if (destination) void remove(destination)
      }}
      onOpenChange={open => {
        if (!open) close()
      }}
    />
  )
}

/** Where alerts are sent. */
export const AlertDestinations = ({
  destinations,
  loading = false,
  onChange,
  adding,
  onAddingChange
}: {
  destinations: AlertDestination[]
  loading?: boolean
  onChange: (change: Change) => void
  /** Whether the dialog for a new one is open, which the page's header opens. */
  adding: boolean
  onAddingChange: (adding: boolean) => void
}) => {
  const t = useTranslations('alerts.destinations')
  const problemText = useDeliveryProblem()
  const [editing, setEditing] = useState<AlertDestination | null>(null)
  const [removing, setRemoving] = useState<AlertDestination | null>(null)
  const { run, pendingKey } = useAction<string>()

  const test = (destination: AlertDestination) =>
    run(
      async () => {
        const tested = unwrapActionResult(await testAlertDestinationAction(destination.id))
        onChange(stored(tested))
        const problem = problemText(tested)
        if (problem) toast({ title: t('test.failed', { name: tested.name }), description: problem, variant: 'danger' })
        else toast({ title: t('test.sent', { name: tested.name }), variant: 'success' })
      },
      { key: destination.id, failed: t('test.failed', { name: destination.name }) }
    )
  const setEnabled = ({ id, name }: AlertDestination, enabled: boolean) =>
    run(async () => onChange(stored(unwrapActionResult(await saveAlertDestinationAction({ id, name, enabled })))), {
      key: id,
      failed: t('saveFailed', { name })
    })
  const saved = (destination: AlertDestination) => {
    onChange(stored(destination))
    onAddingChange(false)
    setEditing(null)
    toast({
      title: t('saved', { name: destination.name }),
      variant: 'success',
      action: { label: t('test.action'), onClick: () => void test(destination) }
    })
  }

  return (
    <>
      <DestinationsGrid
        destinations={destinations}
        loading={loading}
        busyId={pendingKey}
        onAdd={() => onAddingChange(true)}
        onTest={destination => void test(destination)}
        onEdit={setEditing}
        onEnabledChange={(destination, enabled) => void setEnabled(destination, enabled)}
        onRemove={setRemoving}
      />
      <DestinationDialog
        destination={editing}
        open={adding || editing !== null}
        onOpenChange={open => {
          if (open) return
          onAddingChange(false)
          setEditing(null)
        }}
        onSaved={saved}
      />
      <RemoveDialog
        destination={removing}
        onClose={() => setRemoving(null)}
        onRemoved={id => onChange(list => list.filter(destination => destination.id !== id))}
      />
    </>
  )
}
