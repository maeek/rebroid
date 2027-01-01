'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { DialogForm, FormDialog } from '@/components/ui/form-dialog'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { useAction } from '@/hooks/use-action'
import { useDialogPayload } from '@/hooks/use-dialog-payload'
import { machineIconFor } from '@/shared/model/virtual-machines/os-preset-icons'
import { MachineColorField } from '@/shared/ui/machine-icon/machine-color-picker'
import { MachineIconTile } from '@/shared/ui/machine-icon/machine-icon'
import { useCreateFromTemplate } from './create-from-template'
import { useTemplateSpec } from './use-template-spec'
import type { VirtualMachineTemplate } from '@/shared/contracts/virtual-machines'
import type { MachineColorKey } from '@rebroid/core/machines/colors'

const CreateFromTemplateForm = ({
  template,
  mayStart,
  close
}: {
  template: VirtualMachineTemplate
  mayStart: boolean
  close: () => void
}) => {
  const t = useTranslations('virtualMachines')
  const spec = useTemplateSpec()
  const [name, setName] = useState('')
  const [color, setColor] = useState<MachineColorKey | null>(null)
  const [startChosen, setStartChosen] = useState(true)
  const start = mayStart && startChosen
  const { run, pending, failure } = useAction()
  const createFromTemplate = useCreateFromTemplate()
  const shownName = name.trim() || template.name

  const create = () =>
    run(async () => {
      await createFromTemplate(template.id, { name, color, start })
      close()
    })

  return (
    <DialogForm
      submitLabel={t('newMachine.dialog.create')}
      pendingLabel={t('newMachine.dialog.creating')}
      pending={pending}
      failure={failure}
      onSubmit={() => void create()}
    >
      <div className='flex items-center gap-3 rounded-control bg-surface-band p-3'>
        <MachineIconTile
          icon={machineIconFor(template.summary.osPreset)}
          name={shownName}
          color={color}
        />
        <div className='grid min-w-0'>
          <span className='truncate text-sm font-medium'>{t(`provisioning.presets.${template.summary.osPreset}`)}</span>
          <span className='truncate text-xs text-foreground-muted'>{spec(template)}</span>
        </div>
      </div>
      <FormField
        layout='vertical'
        label={t('newMachine.dialog.name')}
      >
        <Input
          value={name}
          maxLength={64}
          placeholder={template.name}
          onChange={event => setName(event.target.value)}
        />
      </FormField>
      <MachineColorField
        name={shownName}
        value={color}
        disabled={pending}
        onChange={setColor}
      />
      {mayStart ? (
        <label className='flex items-center justify-between gap-3 text-sm'>
          {t('newMachine.dialog.start')}
          <Switch
            checked={start}
            onCheckedChange={setStartChosen}
          />
        </label>
      ) : null}
    </DialogForm>
  )
}

export const CreateFromTemplateDialog = ({
  template,
  mayStart,
  onOpenChange
}: {
  template: VirtualMachineTemplate | null
  /** Whether the account may start machines. Without it the new machine stays off. */
  mayStart: boolean
  onOpenChange: (open: boolean) => void
}) => {
  const t = useTranslations('virtualMachines')
  const { payload: shown, onOpenChangeComplete } = useDialogPayload(template)
  return (
    <FormDialog
      open={template !== null}
      onOpenChange={onOpenChange}
      onClosed={() => onOpenChangeComplete(false)}
      size='md'
      title={t('newMachine.dialog.title', { name: shown?.name ?? '' })}
      description={t('newMachine.dialog.description')}
    >
      {shown ? (
        <CreateFromTemplateForm
          template={shown}
          mayStart={mayStart}
          close={() => onOpenChange(false)}
        />
      ) : null}
    </FormDialog>
  )
}
