'use client'

import { useState } from 'react'
import { machineXmlMaxLength } from '@rebroid/core/virtual-machines/limits'
import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DialogHeader } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { Notice } from '@/components/ui/notice'
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle
} from '@/components/ui/responsive-dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { useFailureText } from '@/hooks/use-failure-text'
import { sendBff } from '@/lib/http/bff'
import { ActionResultError, type ActionError } from '@/shared/actions/action-result'
import { XmlEditor } from '@/shared/ui/xml-editor'
import type { VirtualMachineRecipe, VirtualMachineXmlPreview } from '@/shared/contracts/virtual-machines'

/**
 * The domain XML the form makes, to read or edit before creating. Once edited, the XML is what gets created, so the
 * dialog says so and offers to go back to the form's version.
 */
export const MachineXmlDialog = ({
  open,
  onOpenChange,
  hostId,
  name,
  recipe,
  pending,
  failure,
  onEdit,
  onCreate
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  hostId: string
  name: string
  recipe: VirtualMachineRecipe
  pending: boolean
  failure: ActionError | null
  /** The XML changed, so the failure of the last attempt no longer describes it. */
  onEdit: () => void
  onCreate: (xml: string) => void
}) => {
  const t = useTranslations('virtualMachines.provisioning.xml')
  const failureText = useFailureText()
  const [edited, setEdited] = useState<string | null>(null)
  const preview = useQuery({
    queryKey: ['virtual-machines', 'new-machine-xml', hostId, name, recipe],
    queryFn: ({ signal }) =>
      sendBff<VirtualMachineXmlPreview>(
        `/api/bff/virtual-machines/hosts/${encodeURIComponent(hostId)}/machines/preview`,
        { name, recipe },
        'POST',
        signal
      ),
    enabled: open,
    retry: false
  })
  const xml = edited ?? preview.data?.xml ?? ''
  const edit = (value: string | null) => {
    setEdited(value)
    onEdit()
  }
  let problem: string | null = null
  if (preview.data && !xml.trim()) problem = t('empty')
  else if (xml.length > machineXmlMaxLength) problem = t('tooLong', { max: machineXmlMaxLength })
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={next => {
        if (!pending) onOpenChange(next)
      }}
      onOpenChangeComplete={next => {
        if (!next) setEdited(null)
      }}
    >
      <ResponsiveDialogContent
        dialogClassName='sm:max-w-4xl'
        drawerClassName='max-h-[92dvh]'
      >
        <div className='grid min-h-0 gap-4'>
          <DialogHeader>
            <ResponsiveDialogTitle className='flex items-center gap-2 pe-8'>
              {t('title')}
              {edited !== null ? <Badge variant='warning'>{t('edited')}</Badge> : null}
            </ResponsiveDialogTitle>
            <ResponsiveDialogDescription>{t('description')}</ResponsiveDialogDescription>
          </DialogHeader>
          {preview.isPending ? (
            <Skeleton
              aria-label={t('loading')}
              className='h-[min(60dvh,36rem)] rounded-control'
            />
          ) : null}
          {preview.isError ? (
            <Notice
              tone='danger'
              title={failureText.message(preview.error)}
            />
          ) : null}
          {preview.data ? (
            <XmlEditor
              value={xml}
              label={t('label')}
              onChange={value => edit(value === preview.data.xml ? null : value)}
              className='h-[min(60dvh,36rem)]'
            />
          ) : null}
          {problem ? (
            <Notice
              tone='danger'
              title={problem}
            />
          ) : null}
          {failure ? (
            <Notice
              tone='danger'
              title={failureText.message(new ActionResultError(failure))}
              requestId={failure.requestId}
            />
          ) : null}
          <DialogActions
            leading={
              edited !== null ? (
                <Button
                  type='button'
                  variant='ghost'
                  className='me-auto'
                  onClick={() => edit(null)}
                >
                  {t('reset')}
                </Button>
              ) : null
            }
            submitLabel={t('create')}
            pending={pending}
            disabled={!preview.data || problem !== null}
            onSubmit={() => onCreate(xml)}
          />
        </div>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}
