import { useState } from 'react'
import { machineTypeTargets, type WorkflowMachineType } from '@rebroid/core/automation/machine-types'
import { workflowTargetKinds, type WorkflowTargetKind } from '@rebroid/core/automation/target-capabilities'
import { useTranslations } from 'next-intl'
import { ChoiceTiles } from '@/components/ui/choice-tiles'
import { DialogForm, FormDialog } from '@/components/ui/form-dialog'
import { Notice } from '@/components/ui/notice'
import { machineTypeWord } from '@/shared/model/workflows/workflow-machine'
import { UnsupportedStepsNotice } from './unsupported-steps-notice'
import { workflowTypeIcons } from './workflow-type-icons'
import type { UnsupportedUse } from './unsupported-steps'

export type WorkflowStartCounts = {
  schedules: Record<WorkflowTargetKind, number>
  listeners: Record<WorkflowTargetKind, number>
}

export type ChangeTypeProps = {
  /** Null for a workflow without a machine, which is a choice like the others. */
  current: WorkflowMachineType | null
  types: readonly WorkflowMachineType[]
  /** The steps of the workflow that do not work on a type, by what they use. */
  unsupportedOn: (type: WorkflowMachineType | null) => UnsupportedUse[]
  /** The machines of the workflow's schedules and webhook listeners. Null when they could not be read. */
  starts: WorkflowStartCounts | null
  onChange: (type: WorkflowMachineType | null) => void
  returnFocus: () => HTMLElement | null
  onClose: () => void
}

type Choice = WorkflowMachineType | 'none'

const choiceWord = (choice: Choice) => (choice === 'none' ? choice : machineTypeWord(choice))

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
  const currentChoice: Choice = current ?? 'none'
  const choices: Choice[] = [...types, 'none']
  const [chosen, setChosen] = useState(() => choices.find(type => type !== currentChoice))
  const type = chosen === 'none' ? null : chosen
  const changes = type !== undefined && type !== current
  const unsupported = changes ? unsupportedOn(type) : []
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
        submitDisabled={!changes || unsupported.length > 0}
        onSubmit={() => {
          if (!changes || unsupported.length > 0) return
          onChange(type)
          setOpen(false)
        }}
      >
        <ChoiceTiles
          label={t('label')}
          value={chosen}
          onValueChange={setChosen}
          options={choices.map(choice => {
            const Icon = workflowTypeIcons[choice]
            return {
              value: choice,
              title: typeText('name', { type: choiceWord(choice) }),
              detail: choice === 'none' ? t('noMachine') : typeText('description', { type: choiceWord(choice) }),
              leading: <Icon />
            }
          })}
        />
        {changes && unsupported.length > 0 ? (
          <UnsupportedStepsNotice
            type={type}
            steps={unsupported}
            tone='warning'
          />
        ) : null}
        {type && changes && unsupported.length === 0 ? (
          <StoppedStarts
            type={type}
            starts={starts}
          />
        ) : null}
      </DialogForm>
    </FormDialog>
  )
}
