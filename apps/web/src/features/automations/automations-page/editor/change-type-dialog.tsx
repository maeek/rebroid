import { useState, type ReactNode } from 'react'
import { machineTypeTargets, type WorkflowMachineType } from '@rebroid/core/automation/machine-types'
import { workflowTargetKinds, type WorkflowTargetKind } from '@rebroid/core/automation/target-capabilities'
import { useTranslations } from 'next-intl'
import { ChoiceTiles } from '@/components/ui/choice-tiles'
import { DialogActions } from '@/components/ui/dialog-actions'
import { Notice } from '@/components/ui/notice'
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle,
  useResponsiveDialogMode
} from '@/components/ui/responsive-dialog'
import { UnsupportedStepsNotice } from './unsupported-steps-notice'
import type { UnsupportedUse } from './unsupported-steps'

export type WorkflowStartCounts = {
  schedules: Record<WorkflowTargetKind, number>
  listeners: Record<WorkflowTargetKind, number>
}

export type ChangeTypeProps = {
  current: WorkflowMachineType
  types: readonly WorkflowMachineType[]
  /** The steps of the workflow that do not work on a type, by what they use. */
  unsupportedOn: (type: WorkflowMachineType) => UnsupportedUse[]
  /** The machines of the workflow's schedules and webhook listeners. Null when they could not be read. */
  starts: WorkflowStartCounts | null
  onChange: (type: WorkflowMachineType) => void
  returnFocus: () => HTMLElement | null
  onClose: () => void
}

const Body = ({ children }: { children: ReactNode }) => {
  const mode = useResponsiveDialogMode()
  if (mode === 'dialog') return children
  return <div className='grid min-h-0 gap-4 overflow-y-auto px-4 pb-4'>{children}</div>
}

/** What a new type keeps from running: schedules and webhook listeners with a machine of another kind. */
const StoppedStarts = ({ type, starts }: { type: WorkflowMachineType; starts: WorkflowStartCounts | null }) => {
  const t = useTranslations('automationEditor.changeType')
  if (!starts) return <Notice>{t('startsUnknown', { type })}</Notice>
  const others = workflowTargetKinds.filter(kind => kind !== machineTypeTargets[type])
  const countOthers = (counts: Record<WorkflowTargetKind, number>) =>
    others.reduce((count, kind) => count + counts[kind], 0)
  const schedules = countOthers(starts.schedules)
  const listeners = countOthers(starts.listeners)
  if (!schedules && !listeners) return null
  return (
    <Notice>
      {schedules > 0 && <p>{t('schedules', { count: schedules, type })}</p>}
      {listeners > 0 && (
        <p>
          {type === 'docker' ? t('listenersStop', { count: listeners }) : t('listeners', { count: listeners, type })}
        </p>
      )}
    </Notice>
  )
}

/** Changes what a workflow runs on. The form keeps the change until it is saved, so undo takes it back. */
export const ChangeTypeDialog = ({
  current,
  types,
  unsupportedOn,
  starts,
  onChange,
  returnFocus,
  onClose
}: ChangeTypeProps) => {
  const t = useTranslations('automationEditor.changeType')
  const typeText = useTranslations('sharedUi.machineType')
  const [open, setOpen] = useState(true)
  const [chosen, setChosen] = useState(() => types.find(type => type !== current))
  const unsupported = chosen && chosen !== current ? unsupportedOn(chosen) : []
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={setOpen}
      onOpenChangeComplete={visible => {
        if (!visible) onClose()
      }}
    >
      <ResponsiveDialogContent
        dialogClassName='grid gap-4'
        finalFocus={returnFocus}
        showCloseButton={false}
      >
        <Body>
          <div className='grid gap-1'>
            <ResponsiveDialogTitle>{t('title')}</ResponsiveDialogTitle>
            <ResponsiveDialogDescription>{t('description')}</ResponsiveDialogDescription>
          </div>
          <form
            className='grid gap-4'
            onSubmit={event => {
              event.preventDefault()
              if (!chosen || chosen === current || unsupported.length > 0) return
              onChange(chosen)
              setOpen(false)
            }}
          >
            <ChoiceTiles
              label={t('label')}
              value={chosen}
              onValueChange={setChosen}
              options={types.map(type => ({
                value: type,
                title: typeText('name', { type }),
                detail: typeText('description', { type })
              }))}
            />
            {chosen && unsupported.length > 0 ? (
              <UnsupportedStepsNotice
                type={chosen}
                steps={unsupported}
                tone='warning'
              />
            ) : null}
            {chosen && chosen !== current && unsupported.length === 0 ? (
              <StoppedStarts
                type={chosen}
                starts={starts}
              />
            ) : null}
            <DialogActions
              cancelVariant='ghost'
              onCancel={() => setOpen(false)}
              submitLabel={t('title')}
              disabled={!chosen || chosen === current || unsupported.length > 0}
            />
          </form>
        </Body>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}
