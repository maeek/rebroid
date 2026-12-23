'use client'

import { useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { toast } from '@/hooks/use-toast'
import { isDeviceShortcutTarget } from '@/shared/model/shortcut-target'
import type { WorkflowShortcutInput } from '@/shared/contracts/workflow-shortcut'

const ShortcutEditor = dynamic(() => import('./shortcut-editor').then(module => module.ShortcutEditor))

export function SaveWorkflowShortcut({
  prefill,
  canStart = false,
  canPinProfile = false,
  disabled = false
}: {
  prefill: WorkflowShortcutInput | undefined
  canStart?: boolean
  canPinProfile?: boolean
  disabled?: boolean
}) {
  const t = useTranslations('shortcuts.save')
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  return (
    <>
      <Button
        ref={button}
        type='button'
        variant='ghost'
        disabled={!prefill || disabled}
        onClick={() => setOpen(true)}
      >
        {t('action')}
      </Button>
      {open && prefill ? (
        <ShortcutEditor
          scope={isDeviceShortcutTarget(prefill.target) ? prefill.target.kind : 'all'}
          prefill={prefill}
          canStart={canStart}
          canPinProfile={canPinProfile}
          finalFocus={() => button.current}
          onClose={() => setOpen(false)}
          onSave={saved => toast({ title: t('saved'), description: saved.name, variant: 'success' })}
        />
      ) : null}
    </>
  )
}
