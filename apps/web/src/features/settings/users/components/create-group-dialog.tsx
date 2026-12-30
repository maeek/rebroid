'use client'

import { useState } from 'react'
import { IconPlus } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger
} from '@/components/ui/dialog'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { MutationButton } from '@/components/ui/mutation-button'
import { Textarea } from '@/components/ui/textarea'
import { useAction } from '@/hooks/use-action'
import { toast } from '@/hooks/use-toast'
import { createUserGroupAction } from '@/server/users/actions/create-user-group-action'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { useResourceLimitBounds } from '@/shared/model/settings/use-resource-limit-bounds'
import { newGroupPermissions } from '@/shared/permissions/access-levels'
import { defaultUserQuota } from '@/shared/permissions/permissions'
import { CopyPermissionsButton } from './copy-permissions-button'
import { PermissionAreas } from './permission-areas'
import { QuotaFields } from './quota-fields'
import { useCreateDialog } from './use-create-dialog'
import type { CreateUserGroupInput, UserGroup } from '@/shared/contracts/auth-user'
import type { PermissionMap, ResourceQuota } from '@/shared/permissions/permissions'

type CreateGroupDraft = {
  name: string
  description: string
  permissions: PermissionMap
  quotas: Partial<ResourceQuota>
}

const steps = ['details', 'quotas', 'permissions'] as const

const getStepIndicatorClassName = (currentStep: number, itemStep: number) => {
  if (currentStep === itemStep) return 'h-1 rounded-full bg-primary'
  if (itemStep < currentStep) return 'h-1 rounded-full bg-success'
  return 'h-1 rounded-full bg-surface-band'
}

const createInitialGroupDraft = (): CreateGroupDraft => ({
  name: '',
  description: '',
  permissions: { ...newGroupPermissions },
  quotas: { ...defaultUserQuota }
})

const buildCreateGroupInput = (draft: CreateGroupDraft): CreateUserGroupInput => ({
  name: draft.name,
  description: draft.description,
  permissions: draft.permissions,
  quotas: draft.quotas
})

export const CreateGroupDialog = ({
  onCreated,
  disabled = false
}: {
  onCreated: (group: UserGroup) => void
  disabled?: boolean
}) => {
  const t = useTranslations('settingsUsers.createGroup')
  const { open, setOpen } = useCreateDialog(disabled)
  const [step, setStep] = useState(0)
  const [draft, setDraft] = useState<CreateGroupDraft>(createInitialGroupDraft)
  const { run, pending: isSaving } = useAction()
  const resourceLimits = useResourceLimitBounds(open)

  const reset = () => {
    setStep(0)
    setDraft(createInitialGroupDraft())
  }

  const updateDraft = (patch: Partial<CreateGroupDraft>) => {
    setDraft(current => ({ ...current, ...patch }))
  }

  const createGroup = () =>
    run(
      async () => {
        const group = unwrapActionResult(await createUserGroupAction(buildCreateGroupInput(draft)))
        onCreated(group)
        setOpen(false)
        reset()
        toast({ title: t('created'), variant: 'success' })
      },
      { failed: t('createFailed') }
    )

  return (
    <Dialog
      modal
      open={open}
      onOpenChange={nextOpen => {
        if (isSaving) return
        setOpen(nextOpen)
        if (!nextOpen) reset()
      }}
    >
      <DialogTrigger asChild>
        <Button
          size='sm'
          disabled={disabled}
        >
          <IconPlus className='size-4' />
          {t('trigger')}
        </Button>
      </DialogTrigger>
      <DialogContent
        data-editor-dialog=''
        className='flex max-h-[min(52rem,calc(100dvh-2rem))] flex-col sm:max-w-3xl'
      >
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>

        <ol
          aria-label={t('progress')}
          className='grid grid-cols-3 gap-2'
        >
          {steps.map((label, index) => (
            <li
              key={label}
              data-testid={`group-step-${index + 1}`}
              aria-current={step === index ? 'step' : undefined}
              className='grid gap-1'
            >
              <span className={getStepIndicatorClassName(step, index)} />
              <span
                className={step === index ? 'text-xs font-medium text-foreground' : 'text-xs text-foreground-muted'}
              >
                {t('stepLabel', { number: index + 1, step: t(`steps.${label}`) })}
              </span>
            </li>
          ))}
        </ol>

        <div className='min-h-0 flex-1 overflow-y-auto transform-gpu px-0.5 py-1'>
          {step === 0 ? (
            <div className='grid gap-5'>
              <div className='grid gap-x-form-column gap-y-4 md:grid-cols-2'>
                <FormField
                  label={t('name')}
                  layout='vertical'
                  required
                >
                  <Input
                    value={draft.name}
                    required
                    aria-required='true'
                    placeholder={t('namePlaceholder')}
                    onChange={event => updateDraft({ name: event.target.value })}
                  />
                </FormField>
              </div>
              <FormField
                label={t('descriptionLabel')}
                layout='vertical'
                description={t('descriptionHint')}
              >
                <Textarea
                  value={draft.description}
                  rows={4}
                  placeholder={t('descriptionPlaceholder')}
                  onChange={event => updateDraft({ description: event.target.value })}
                />
              </FormField>
            </div>
          ) : null}

          {step === 1 ? (
            <div className='grid gap-5'>
              <QuotaFields
                quotas={draft.quotas}
                resourceLimits={resourceLimits}
                onChange={quotas => updateDraft({ quotas })}
              />
            </div>
          ) : null}

          {step === 2 ? (
            <div className='grid gap-5'>
              <PermissionAreas
                disabled={isSaving}
                permissions={draft.permissions}
                onChange={permissions => updateDraft({ permissions })}
                actions={
                  <CopyPermissionsButton
                    disabled={isSaving}
                    onCopy={permissions => updateDraft({ permissions })}
                  />
                }
              />
            </div>
          ) : null}
        </div>

        <DialogFooter className='justify-between border-t border-surface-border/55 pt-4'>
          <Button
            type='button'
            variant='secondary'
            disabled={isSaving || step === 0}
            onClick={() => setStep(current => Math.max(0, current - 1))}
          >
            {t('back')}
          </Button>
          {step < steps.length - 1 ? (
            <Button
              type='button'
              disabled={!draft.name.trim()}
              onClick={() => setStep(current => Math.min(steps.length - 1, current + 1))}
            >
              {t('next')}
            </Button>
          ) : (
            <MutationButton
              type='button'
              pending={isSaving}
              pendingLabel={t('creating')}
              disabled={!draft.name.trim()}
              onClick={() => void createGroup()}
            >
              {t('submit')}
            </MutationButton>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
