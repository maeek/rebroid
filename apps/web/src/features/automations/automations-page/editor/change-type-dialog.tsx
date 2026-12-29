import { useState } from 'react'
import { machineTypeTargets, type WorkflowMachineType } from '@rebroid/core/automation/machine-types'
import { workflowTargetKinds, type WorkflowTargetKind } from '@rebroid/core/automation/target-capabilities'
import { useTranslations } from 'next-intl'
import { ChoiceTiles } from '@/components/ui/choice-tiles'
import { DialogForm, FormDialog } from '@/components/ui/form-dialog'
import { Notice } from '@/components/ui/notice'
import { machineTypeWord } from '@/shared/model/workflows/workflow-machine'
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

/** What a new type keeps from running: schedules and webhook listeners with a machine of another kind. */
const StoppedStarts = ({ type, starts }: { type: WorkflowMachineType; starts: WorkflowStartCounts | null }) => {
  const t = useTranslations('automationEditor.changeType')
  if (!starts) return <Notice>{t('startsUnknown', { type: machineTypeWord(type) })}</Notice>
  const others = workflowTargetKinds.filter(kind => kind !== machineTypeTargets[type])
  const countOthers = (counts: Record<WorkflowTargetKind, number>) =>
    others.reduce((count, kind) => count + counts[kind], 0)
  const schedules = countOthers(starts.schedules)
  const listeners = countOthers(starts.listeners)
  if (!schedules && !listeners) return null
  return (
    <Notice>
      {schedules > 0 && <p>{t('schedules', { count: schedules, type: machineTypeWord(type) })}</p>}
      {listeners > 0 && (
        <p>
          {type === 'docker'
            ? t('listenersStop', { count: listeners })
            : t('listeners', { count: listeners, type: machineTypeWord(type) })}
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
    <FormDialog
      open={open}
      onOpenChange={setOpen}
      onClosed={onClose}
      title={t('title')}
      description={t('description')}
      finalFocus={returnFocus}
    >
      <DialogForm
        submitLabel={t('title')}
        submitDisabled={!chosen || chosen === current || unsupported.length > 0}
        onSubmit={() => {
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
            title: typeText('name', { type: machineTypeWord(type) }),
            detail: typeText('description', { type: machineTypeWord(type) })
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
      </DialogForm>
    </FormDialog>
  )
}
