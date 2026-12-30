'use client'

import { useState } from 'react'
import { machineXmlMaxLength } from '@rebroid/core/virtual-machines/limits'
import { useTranslations } from 'next-intl'
import { DialogHeader } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { Hint } from '@/components/ui/hint'
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle
} from '@/components/ui/responsive-dialog'
import { XmlEditor } from '@/shared/ui/xml-editor'

/** Edits the text of the imported file. Applying it plans the import again, so no second kind of XML comes about. */
export const ImportXmlDialog = ({
  open,
  onOpenChange,
  xml,
  onApply
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  xml: string
  onApply: (xml: string) => void
}) => {
  const t = useTranslations('virtualMachines.import.xml')
  const tXml = useTranslations('virtualMachines.provisioning.xml')
  const [edited, setEdited] = useState<string | null>(null)
  const text = edited ?? xml
  let problem: string | null = null
  if (!text.trim()) problem = tXml('empty')
  else if (text.length > machineXmlMaxLength) problem = tXml('tooLong', { max: machineXmlMaxLength })
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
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
            <ResponsiveDialogTitle className='pe-8'>{t('title')}</ResponsiveDialogTitle>
            <ResponsiveDialogDescription>{t('description')}</ResponsiveDialogDescription>
          </DialogHeader>
          <XmlEditor
            value={text}
            label={t('label')}
            onChange={value => setEdited(value === xml ? null : value)}
            className='h-[min(60dvh,36rem)]'
          />
          {problem ? <Hint tone='danger'>{problem}</Hint> : null}
          <DialogActions
            submitLabel={t('apply')}
            disabled={edited === null || problem !== null}
            onSubmit={() => {
              if (edited !== null) onApply(edited)
              onOpenChange(false)
            }}
          />
        </div>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}
