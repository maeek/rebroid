'use client'

import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { DialogForm, FormDialog } from '@/components/ui/form-dialog'
import { useAction } from '@/hooks/use-action'
import { toast } from '@/hooks/use-toast'
import { saveVirtualMachineTemplateAction } from '@/server/orchestrator/virtual-machines/actions/provisioning-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { emptyTemplateDetails, TemplateDetailsFields, type TemplateDetails } from './template-details-fields'
import { machineTemplatesQueryKey } from './use-machine-templates'
import type { VirtualMachineRecipe } from '@/shared/contracts/virtual-machines'

type SaveTemplateProps = {
  hostId: string
  recipe: VirtualMachineRecipe
  suggestedName: string
}

const SaveTemplateForm = ({ hostId, recipe, suggestedName, close }: SaveTemplateProps & { close: () => void }) => {
  const t = useTranslations('virtualMachines')
  const queryClient = useQueryClient()
  const [details, setDetails] = useState<TemplateDetails>(() => emptyTemplateDetails(suggestedName))
  const [submitted, setSubmitted] = useState(false)
  const { run, pending, failure } = useAction()

  const save = async () => {
    setSubmitted(true)
    if (!details.name.trim()) return
    await run(async () => {
      const template = unwrapActionResult(
        await saveVirtualMachineTemplateAction({
          id: null,
          name: details.name.trim(),
          description: details.description.trim(),
          hostId,
          recipe,
          maxPerUser: details.maxPerUser,
          enabled: details.enabled
        })
      )
      await queryClient.invalidateQueries({ queryKey: machineTemplatesQueryKey })
      close()
      toast({ title: t('templates.form.saved', { name: template.name }), variant: 'success' })
    })
  }

  return (
    <DialogForm
      submitLabel={t('templates.form.save')}
      pendingLabel={t('templates.form.saving')}
      pending={pending}
      failure={failure}
      onSubmit={() => void save()}
    >
      <TemplateDetailsFields
        stacked
        details={details}
        showErrors={submitted}
        onChange={setDetails}
      />
    </DialogForm>
  )
}

/** Keeps the form's machine as a template people can create from. */
export const SaveTemplateDialog = ({
  open,
  onOpenChange,
  ...form
}: SaveTemplateProps & { open: boolean; onOpenChange: (open: boolean) => void }) => {
  const t = useTranslations('virtualMachines')
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('provisioning.summary.saveTemplate')}
    >
      <SaveTemplateForm
        {...form}
        close={() => onOpenChange(false)}
      />
    </FormDialog>
  )
}
