import { useState, type ReactNode } from 'react'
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
import type { AvailableMachineType } from '@/shared/model/workflows/workflow-machine'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'

export type ChangeTypeProps = {
  current: WorkflowMachineType
  types: readonly AvailableMachineType[]
  /** The steps of the workflow that do not work on a type, by what they use. */
  unsupportedOn: (type: AvailableMachineType) => string[]
  /** Schedules and webhook listeners of the workflow, which run on devices only. Null when they could not be read. */
  startCount: number | null
  onChange: (type: AvailableMachineType) => void
  returnFocus: () => HTMLElement | null
  onClose: () => void
}

const Body = ({ children }: { children: ReactNode }) => {
  const mode = useResponsiveDialogMode()
  if (mode === 'dialog') return children
  return <div className='grid min-h-0 gap-4 overflow-y-auto px-4 pb-4'>{children}</div>
}

/** Changes what a workflow runs on. The form keeps the change until it is saved, so undo takes it back. */
export const ChangeTypeDialog = ({
  current,
  types,
  unsupportedOn,
  startCount,
  onChange,
  returnFocus,
  onClose
}: ChangeTypeProps) => {
  const t = useTranslations('automationEditor.changeType')
  const typeText = useTranslations('sharedUi.machineType')
  const descriptions = { android: typeText('android'), 'virtual-machine': typeText('virtualMachine') }
  const [open, setOpen] = useState(true)
  const [chosen, setChosen] = useState(() => types.find(type => type !== current))
  const unsupported = chosen && chosen !== current ? unsupportedOn(chosen) : []
  const stops =
    chosen !== undefined && chosen !== current && chosen !== 'android' && startCount !== 0 && unsupported.length === 0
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
                detail: descriptions[type]
              }))}
            />
            {chosen && unsupported.length > 0 ? (
              <UnsupportedStepsNotice
                type={chosen}
                steps={unsupported}
                tone='warning'
              />
            ) : null}
            {stops ? (
              <Notice>{startCount === null ? t('startsUnknown') : t('starts', { count: startCount })}</Notice>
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
