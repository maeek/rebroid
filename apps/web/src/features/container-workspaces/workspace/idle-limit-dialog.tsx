'use client'

import { useState } from 'react'
import { workspaceTemplateLimits } from '@rebroid/core/contracts/container-workspace-values'
import { useTranslations } from 'next-intl'
import { DialogHeader } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { FormField } from '@/components/ui/form-field'
import { Notice } from '@/components/ui/notice'
import { NumberInput } from '@/components/ui/number-input'
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle
} from '@/components/ui/responsive-dialog'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { useFailureText } from '@/hooks/use-failure-text'
import { setContainerWorkspaceIdleLimitAction } from '@/server/orchestrator/container-workspaces/actions'
import { ActionResultError, type ActionError } from '@/shared/actions/action-result'
import type { ContainerWorkspace } from '@/shared/contracts/container-workspaces'

const stops = ['workspace', 'own', 'never'] as const
type Stop = (typeof stops)[number]

const { min, max } = workspaceTemplateLimits.idleMinutes
const usualMinutes = 60

const stopOf = ({ own, minutes }: ContainerWorkspace['idleLimit']): Stop => {
  if (!own) return 'workspace'
  return minutes === null ? 'never' : 'own'
}

const IdleLimitForm = ({
  workspace,
  onSaved
}: {
  workspace: Pick<ContainerWorkspace, 'id' | 'idleLimit'>
  onSaved: (workspace: ContainerWorkspace) => void
}) => {
  const t = useTranslations('containerWorkspaces.idleLimit')
  const failureText = useFailureText()
  const { idleLimit } = workspace
  const [stop, setStop] = useState(() => stopOf(idleLimit))
  const [minutes, setMinutes] = useState(String(idleLimit.minutes ?? idleLimit.inheritedMinutes ?? usualMinutes))
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<ActionError | null>(null)
  const own = Number(minutes)
  const invalid = stop === 'own' && !(Number.isInteger(own) && own >= min && own <= max)

  const save = async () => {
    if (invalid) return
    setPending(true)
    setFailure(null)
    try {
      const chosen: Record<Stop, number | null> = { workspace: null, own, never: 0 }
      const result = await setContainerWorkspaceIdleLimitAction(workspace.id, { minutes: chosen[stop] })
      if (result.ok) onSaved(result.data)
      else setFailure(result.error)
    } finally {
      setPending(false)
    }
  }

  const inherited =
    idleLimit.inheritedMinutes === null ? t('inheritedNever') : t('inherited', { minutes: idleLimit.inheritedMinutes })
  return (
    <>
      <div className='grid gap-3'>
        <SegmentedControl
          aria-label={t('label')}
          value={stop}
          disabled={pending}
          options={stops.map(value => ({ value, label: t(`options.${value}`) }))}
          onValueChange={setStop}
        />
        {stop === 'own' ? (
          <FormField
            layout='vertical'
            label={t('minutes')}
            error={invalid ? t('range', { min, max }) : undefined}
          >
            <NumberInput
              value={minutes}
              min={min}
              max={max}
              step={1}
              buttonStep={15}
              unit={t('unit')}
              disabled={pending}
              onChange={event => setMinutes(event.target.value)}
            />
          </FormField>
        ) : (
          <p className='text-sm text-foreground-muted'>{stop === 'never' ? t('never') : inherited}</p>
        )}
      </div>
      {failure ? (
        <Notice
          tone='danger'
          title={failureText.message(new ActionResultError(failure))}
          requestId={failure.requestId}
        />
      ) : null}
      <DialogActions
        submitLabel={t('save')}
        pending={pending}
        pendingLabel={t('saving')}
        onSubmit={() => void save()}
      />
    </>
  )
}

/** Changes when one container stops because its screen is closed, or keeps it running. */
export const IdleLimitDialog = ({
  workspace,
  open,
  onOpenChange,
  onSaved
}: {
  workspace: Pick<ContainerWorkspace, 'id' | 'idleLimit'>
  open: boolean
  onOpenChange: (open: boolean) => void
  onSaved: (workspace: ContainerWorkspace) => void
}) => {
  const t = useTranslations('containerWorkspaces.idleLimit')
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
    >
      <ResponsiveDialogContent
        dialogClassName='sm:max-w-md'
        drawerClassName='max-h-[92dvh]'
      >
        <ResponsiveDialogBody>
          <DialogHeader>
            <ResponsiveDialogTitle className='pe-8'>{t('title')}</ResponsiveDialogTitle>
            <ResponsiveDialogDescription>{t('description')}</ResponsiveDialogDescription>
          </DialogHeader>
          <IdleLimitForm
            workspace={workspace}
            onSaved={saved => {
              onSaved(saved)
              onOpenChange(false)
            }}
          />
        </ResponsiveDialogBody>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}
