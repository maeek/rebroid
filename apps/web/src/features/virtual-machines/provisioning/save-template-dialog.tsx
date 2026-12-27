'use client'

import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { DialogHeader } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { Notice } from '@/components/ui/notice'
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogTitle,
  useResponsiveDialogMode
} from '@/components/ui/responsive-dialog'
import { useAction } from '@/hooks/use-action'
import { toast } from '@/hooks/use-toast'
import { cn } from '@/lib/utils'
import { saveVirtualMachineTemplateAction } from '@/server/orchestrator/virtual-machines/actions/provisioning-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { emptyTemplateDetails, TemplateDetailsFields, type TemplateDetails } from './template-details-fields'
import { machineTemplatesQueryKey } from './use-machine-templates'
import type { VirtualMachineRecipe } from '@/shared/contracts/virtual-machines'

const Body = ({ children }: { children: React.ReactNode }) => {
  const mode = useResponsiveDialogMode()
  return <div className={cn('grid gap-4', mode === 'drawer' && 'min-h-0 overflow-y-auto px-5 pb-5')}>{children}</div>
}

/** Keeps the form's machine as a template people can create from. */
export const SaveTemplateDialog = ({
  open,
  onOpenChange,
  hostId,
  recipe,
  suggestedName
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  hostId: string
  recipe: VirtualMachineRecipe
  suggestedName: string
}) => {
  const t = useTranslations('virtualMachines')
  const queryClient = useQueryClient()
  const [details, setDetails] = useState<TemplateDetails | null>(null)
  const [submitted, setSubmitted] = useState(false)
  const { run, pending, failure, clearFailure } = useAction()
  const shown = details ?? emptyTemplateDetails(suggestedName)

  const save = async () => {
    setSubmitted(true)
    if (!shown.name.trim()) return
    await run(async () => {
      const template = unwrapActionResult(
        await saveVirtualMachineTemplateAction(null, {
          name: shown.name.trim(),
          description: shown.description.trim(),
          hostId,
          recipe,
          maxPerUser: shown.maxPerUser,
          enabled: shown.enabled
        })
      )
      await queryClient.invalidateQueries({ queryKey: machineTemplatesQueryKey })
      onOpenChange(false)
      toast({ title: t('templates.form.saved', { name: template.name }), variant: 'success' })
    })
  }

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={next => {
        if (!pending) onOpenChange(next)
      }}
      onOpenChangeComplete={next => {
        if (next) return
        setDetails(null)
        setSubmitted(false)
        clearFailure()
      }}
    >
      <ResponsiveDialogContent
        dialogClassName='sm:max-w-lg'
        drawerClassName='max-h-[92dvh]'
      >
        <Body>
          <DialogHeader>
            <ResponsiveDialogTitle className='pe-8'>{t('provisioning.summary.saveTemplate')}</ResponsiveDialogTitle>
          </DialogHeader>
          <form
            noValidate
            className='grid gap-4'
            onSubmit={event => {
              event.preventDefault()
              void save()
            }}
          >
            <TemplateDetailsFields
              stacked
              details={shown}
              showErrors={submitted}
              onChange={setDetails}
            />
            {failure ? (
              <Notice
                tone='danger'
                title={failure.message}
                requestId={failure.requestId}
              />
            ) : null}
            <DialogActions
              submitLabel={t('templates.form.save')}
              pending={pending}
              pendingLabel={t('templates.form.saving')}
            />
          </form>
        </Body>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}
