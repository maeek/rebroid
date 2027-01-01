'use client'

import { useRef, useState } from 'react'
import { cutText } from '@rebroid/core/text/cut-text'
import { IconPlayerPlay, IconSchema } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { FormField } from '@/components/ui/form-field'
import { Notice } from '@/components/ui/notice'
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import { Switch } from '@/components/ui/switch'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useApplicationViewerContext } from '@/features/applications/detail/application-viewer-context'
import { useRemoveApplicationProfile } from '@/features/applications/manage/use-remove-application-profile'
import { SaveWorkflowShortcut } from '@/features/shortcuts/save-workflow-shortcut'
import { useFailureText } from '@/hooks/use-failure-text'
import { usePickerOptions } from '@/hooks/use-picker-options'
import { toast } from '@/hooks/use-toast'
import { useValueChange } from '@/hooks/use-value-change'
import { getBff } from '@/lib/http/bff'
import { runAutomationAction } from '@/server/orchestrator/automations/automation-run-actions'
import { shortcutInputsFromRun } from '@/shared/model/shortcut-inputs'
import { resolveRunLaunchAccess } from '@/shared/permissions/workflows'
import { ApplicationProfileSelect } from '@/shared/ui/application-profile/application-profile-select'
import { hasPickedObjects } from '@/shared/ui/automation/resource-input-field'
import { useManualRunInputs } from '@/shared/ui/automation/use-manual-run-inputs'
import { useStartWorkflowRun } from '@/shared/ui/automation/use-start-workflow-run'
import { WorkflowRunFields } from '@/shared/ui/automation/workflow-run-inputs'
import { PageBarAction } from '@/shared/ui/page/page-action-bar'
import type { ApplicationProfileMode } from '@/shared/contracts/application'
import type { AutomationRun, RunnableAutomationOption } from '@/shared/contracts/automation'

const readRunnableWorkflows = (signal: AbortSignal) =>
  getBff<RunnableAutomationOption[]>('/api/bff/automations/runnable-options', signal)

export const AppAutomationRunAction = ({
  onRunStarted,
  initialWorkflowId
}: {
  initialWorkflowId?: string
  onRunStarted?: (run: AutomationRun, workflowName: string | null) => void
}) => {
  const t = useTranslations('viewer.actions.runWorkflow')
  const failureText = useFailureText()
  const { app, permissions } = useApplicationViewerContext()
  const removeProfile = useRemoveApplicationProfile()
  const cancelButton = useRef<HTMLButtonElement>(null)
  const [open, setDialogOpen] = useState(Boolean(initialWorkflowId))
  const setOpen = (next: boolean) => {
    if (!next) inputs.setValues({})
    setDialogOpen(next)
  }
  const {
    items: automations,
    loading,
    error: loadError,
    retry
  } = usePickerOptions(['runnable-workflows'], open && !!app?.id, readRunnableWorkflows)
  const [automationId, setAutomationId] = useState<string | undefined>(initialWorkflowId)
  const selectedWorkflow =
    automationId === undefined ? automations?.[0] : automations?.find(workflow => workflow.id === automationId)
  const inputs = useManualRunInputs(selectedWorkflow)
  const [profileMode, setProfileMode] = useState<ApplicationProfileMode>(() => app?.profileMode ?? 'persistent')
  const [profileName, setProfileName] = useState(() => app?.profileName ?? 'default')
  const [startIfNeeded, setStartIfNeeded] = useState(true)
  const { start, pending: running } = useStartWorkflowRun()

  if (automationId === undefined && selectedWorkflow) setAutomationId(selectedWorkflow.id)

  useValueChange([app?.profileMode, app?.profileName, open], () => {
    if (!open) return
    setProfileMode(app?.profileMode ?? 'persistent')
    setProfileName(app?.profileName ?? 'default')
  })

  if (!app?.id) {
    return null
  }

  const { canDeleteProfiles, canStart, canSwitchProfile: canPinProfile } = resolveRunLaunchAccess(permissions)

  const deleteProfile = async (deletedProfileName: string) => {
    await removeProfile(deletedProfileName)
    if (profileMode === 'persistent' && profileName.trim() === deletedProfileName.trim()) {
      setProfileName('default')
    }
  }

  const run = async () => {
    if (!selectedWorkflow) return
    await start(
      () =>
        runAutomationAction({
          id: selectedWorkflow.id,
          input: {
            targetDeviceId: app.id,
            ...inputs.payload,
            ...(canPinProfile
              ? { profileMode, profileName: profileName.trim() || 'default' }
              : { useCurrentProfile: true }),
            startPolicy: startIfNeeded && canStart ? 'start-if-needed' : 'require-running'
          }
        }),
      {
        started: result => {
          // A caller that opens the run already shows its status, so the toast is only for callers that stay put.
          if (onRunStarted) onRunStarted(result, selectedWorkflow.name)
          else
            toast({
              title: t('queued'),
              description: t('queuedDescription', { run: result.id.slice(0, 8) }),
              variant: 'success'
            })
          setOpen(false)
        },
        staleInputs: () => {
          inputs.setValues({})
          retry()
        },
        failed: t('failed'),
        fallback: t('failedFallback')
      }
    )
  }

  return (
    <>
      <PageBarAction
        place='section'
        icon={IconSchema}
        label={t('short')}
        name={t('action')}
        onClick={() => setOpen(true)}
      >
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant='secondary'
              onClick={() => setOpen(true)}
            >
              <IconSchema className='size-4' />
              {t('action')}
            </Button>
          </TooltipTrigger>
          <TooltipContent>{t('action')}</TooltipContent>
        </Tooltip>
      </PageBarAction>
      <Dialog
        open={open}
        onOpenChange={next => {
          if (!running) setOpen(next)
        }}
      >
        <DialogContent
          initialFocus={cancelButton}
          data-editor-dialog=''
          className='sm:max-w-2xl'
          showCloseButton={!running}
        >
          <DialogHeader>
            <DialogTitle>{t('title')}</DialogTitle>
            <DialogDescription>{t('description')}</DialogDescription>
          </DialogHeader>
          <fieldset
            disabled={running}
            className='grid min-w-0 gap-4'
          >
            <FormField
              label={t('workflow')}
              layout='vertical'
              error={
                !loading && !loadError && initialWorkflowId && !!automations?.length && !selectedWorkflow
                  ? t('unavailable')
                  : undefined
              }
            >
              <SingleSelectCombobox
                value={selectedWorkflow?.id ?? ''}
                disabled={running || !automations?.length}
                onValueChange={id => {
                  setAutomationId(id)
                  inputs.setValues({})
                }}
                placeholder={t('searchWorkflows')}
                options={automations?.map(workflow => ({ value: workflow.id, label: workflow.name })) ?? []}
              />
            </FormField>
            <WorkflowRunFields
              workflow={selectedWorkflow}
              values={inputs.values}
              onChange={inputs.setValues}
            />
            {loadError ? <Notice tone='danger'>{failureText.message(loadError, t('loadFailed'))}</Notice> : null}
            {loading && !automations?.length ? (
              <p
                role='status'
                className='text-sm text-foreground-muted'
              >
                {t('loading')}
              </p>
            ) : null}
            {!loading && !loadError && automations?.length === 0 ? (
              <p className='text-sm text-foreground-muted'>{t('empty')}</p>
            ) : null}
            <ApplicationProfileSelect
              mode={profileMode}
              name={profileName}
              savedProfiles={app.savedProfiles ?? []}
              selectedProfile={{ mode: app.profileMode, name: app.profileName ?? 'default' }}
              disabled={running || !canPinProfile}
              canDeleteProfiles={canDeleteProfiles}
              onDeleteProfile={deleteProfile}
              onModeChange={setProfileMode}
              onNameChange={setProfileName}
            />
            <FormField
              label={t('startIfNeeded')}
              description={t('startIfNeededDescription')}
              layout='vertical'
            >
              <Switch
                checked={startIfNeeded && canStart}
                disabled={running || !canStart}
                onCheckedChange={setStartIfNeeded}
              />
            </FormField>
          </fieldset>
          <DialogActions
            leading={
              <>
                <SaveWorkflowShortcut
                  disabled={running}
                  canStart={canStart}
                  canPinProfile={canPinProfile}
                  prefill={
                    selectedWorkflow && {
                      name: cutText(selectedWorkflow.name, 60),
                      inputSettings: shortcutInputsFromRun(selectedWorkflow, inputs.values),
                      automationId: selectedWorkflow.id,
                      presentation: 'stay-here',
                      target: {
                        kind: 'managed',
                        targetDeviceId: app.id,
                        startPolicy: startIfNeeded && canStart ? 'start-if-needed' : 'require-running',
                        profile:
                          canPinProfile &&
                          (profileMode !== app.profileMode || profileName !== (app.profileName ?? 'default'))
                            ? { binding: 'pinned', profileMode, profileName: profileName.trim() || 'default' }
                            : { binding: 'current' }
                      }
                    }
                  }
                />
                {loadError ? (
                  <Button
                    type='button'
                    variant='ghost'
                    onClick={retry}
                    disabled={loading || running}
                  >
                    {t('retry')}
                  </Button>
                ) : null}
              </>
            }
            cancelRef={cancelButton}
            onCancel={() => setOpen(false)}
            disabled={!selectedWorkflow || !hasPickedObjects(selectedWorkflow.resourceInputs, inputs.values)}
            pending={running}
            pendingLabel={t('queuing')}
            onSubmit={() => void run()}
            submitLabel={
              <>
                <IconPlayerPlay className='size-4' />
                {t('action')}
              </>
            }
          />
        </DialogContent>
      </Dialog>
    </>
  )
}
