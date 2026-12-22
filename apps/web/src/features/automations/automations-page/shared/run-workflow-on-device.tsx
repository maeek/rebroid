'use client'

import { useState } from 'react'
import { IconPlayerPlay } from '@tabler/icons-react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger
} from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { Notice } from '@/components/ui/notice'
import { afterClosingBackEntry } from '@/lib/navigation/back-layers'
import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import { externalDeviceHref } from '@/shared/model/applications/external-device-links'
import { pagePath, withQuery } from '@/shared/navigation/path'
import { useWorkflowTargetOptions, WorkflowTargetField, workflowTargetChoice } from './workflow-target-field'
import type { Route } from 'next'

export function RunWorkflowOnDevice({
  workflow,
  disabled,
  open: controlledOpen,
  onOpenChange,
  label,
  onNavigate
}: {
  workflow: { id: string; name: string }
  open?: boolean
  onOpenChange?: (open: boolean) => void
  label?: string
  disabled?: boolean
  onNavigate?: (href: Route) => void
}) {
  const t = useTranslations('automationWorkflows.runOnDevice')
  const [localOpen, setLocalOpen] = useState(false)
  const open = controlledOpen ?? localOpen
  const setOpen = onOpenChange ?? setLocalOpen
  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
    >
      <DialogTrigger asChild>
        <Button
          type='button'
          variant='secondary'
          className='max-lg:min-h-11'
          data-workflow-run-on-device=''
          disabled={disabled}
        >
          <IconPlayerPlay
            aria-hidden
            className='size-4'
          />
          {label ?? t('button')}
        </Button>
      </DialogTrigger>
      <WorkflowDevicePicker
        workflow={workflow}
        close={() => setOpen(false)}
        onNavigate={onNavigate}
      />
    </Dialog>
  )
}

export function WorkflowDevicePicker({
  workflow,
  close,
  onNavigate
}: {
  workflow: { id: string; name: string }
  close: () => void
  onNavigate?: (href: Route) => void
}) {
  const t = useTranslations('automationWorkflows.runOnDevice')
  return (
    <DialogContent>
      <DialogHeader>
        <DialogTitle>{t('title')}</DialogTitle>
        <DialogDescription>{t('description', { name: workflow.name })}</DialogDescription>
      </DialogHeader>
      <WorkflowDeviceChoices
        workflowId={workflow.id}
        close={close}
        onNavigate={onNavigate}
      />
    </DialogContent>
  )
}

function WorkflowDeviceChoices({
  workflowId,
  close,
  onNavigate
}: {
  workflowId: string
  close: () => void
  onNavigate?: (href: Route) => void
}) {
  const t = useTranslations('automationWorkflows')
  const router = useRouter()
  const [choice, setChoice] = useState('')
  const options = useWorkflowTargetOptions(['workflow-run-targets', workflowId])
  const targets = options.data?.targets ?? []
  const target = targets.find(item => workflowTargetChoice(item) === choice)
  const runnable = options.data?.workflows.some(item => item.id === workflowId)
  const navigate = (href: Route) => {
    close()
    afterClosingBackEntry(() => (onNavigate ?? router.push)(href))
  }
  const continueToDevice = () => {
    if (!target || !runnable || options.isFetching || options.error) return
    const deviceHref = target.kind === 'managed' ? appResourceHref : externalDeviceHref
    navigate(deviceHref(target.id, 'workflows', { launchWorkflow: workflowId }))
  }
  return (
    <>
      <WorkflowTargetField
        options={options}
        value={choice}
        onValueChange={setChoice}
        label={t('runOnDevice.targetLabel')}
        placeholder={t('runOnDevice.targetPlaceholder')}
        unavailable={runnable ? null : <Notice>{t('runOnDevice.unavailable')}</Notice>}
        empty={
          <Notice
            title={t('runOnDevice.noDevicesTitle')}
            description={t('runOnDevice.noDevicesDescription')}
          >
            <Button
              type='button'
              variant='outline'
              onClick={() => navigate(withQuery(pagePath('/machines'), { source: 'managed' }))}
            >
              {t('inventory.managed')}
            </Button>
            {options.data?.canBrowseExternal && (
              <Button
                type='button'
                variant='outline'
                onClick={() => navigate(withQuery(pagePath('/machines'), { source: 'external' }))}
              >
                {t('inventory.external')}
              </Button>
            )}
          </Notice>
        }
      />
      <DialogActions
        submitLabel={t('runOnDevice.review')}
        disabled={!target || !runnable || options.isFetching || !!options.error}
        onSubmit={continueToDevice}
      />
    </>
  )
}
