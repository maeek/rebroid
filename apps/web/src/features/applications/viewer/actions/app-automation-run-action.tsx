'use client'

import { useRef, useState } from 'react'
import { IconPlayerPlay, IconSchema } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { FormField } from '@/components/ui/form-field'
import { MutationButton } from '@/components/ui/mutation-button'
import { Notice } from '@/components/ui/notice'
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import { Switch } from '@/components/ui/switch'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useApplicationViewerContext } from '@/features/applications/detail/application-viewer-context'
import { useRemoveApplicationProfile } from '@/features/applications/manage/use-remove-application-profile'
import { SaveWorkflowShortcut } from '@/features/shortcuts/save-workflow-shortcut'
import { usePickerOptions } from '@/hooks/use-picker-options'
import { toast } from '@/hooks/use-toast'
import { useValueChange } from '@/hooks/use-value-change'
import { failureToastFields, getDisplayErrorMessage } from '@/lib/error-utils'
import { getBff } from '@/lib/http/bff'
import { runAutomationAction } from '@/server/orchestrator/automations/automation-run-actions'
import { shortcutInputsFromRun } from '@/shared/model/shortcut-inputs'
import { hasPermission } from '@/shared/permissions/permissions'
import { ApplicationProfileSelect } from '@/shared/ui/application-profile/application-profile-select'
import { staleRunInputsMessage, useManualRunInputs } from '@/shared/ui/automation/use-manual-run-inputs'
import { WorkflowRunInputs } from '@/shared/ui/automation/workflow-run-inputs'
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
  const { app, permissions } = useApplicationViewerContext()
  const removeProfile = useRemoveApplicationProfile()
  const mutationPending = useRef(false)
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
  const [running, setRunning] = useState(false)

  if (automationId === undefined && selectedWorkflow) setAutomationId(selectedWorkflow.id)

  useValueChange([app?.profileMode, app?.profileName, open], () => {
    if (!open) return
    setProfileMode(app?.profileMode ?? 'persistent')
    setProfileName(app?.profileName ?? 'default')
  })

  if (!app?.id) {
    return null
  }

  const canDeleteProfiles = hasPermission(permissions, 'applications:delete')
  const canStart = hasPermission(permissions, 'applications:start')
  const canPinProfile = hasPermission(permissions, 'applications:switch-profile')

  const deleteProfile = async (deletedProfileName: string) => {
    await removeProfile(deletedProfileName)
    if (profileMode === 'persistent' && profileName.trim() === deletedProfileName.trim()) {
      setProfileName('default')
    }
  }

  const run = async () => {
    if (!selectedWorkflow || mutationPending.current) return
    mutationPending.current = true
    setRunning(true)
    try {
      const result = await runAutomationAction(selectedWorkflow.id, {
        targetDeviceId: app.id,
        ...inputs.payload,
        ...(canPinProfile
          ? { profileMode, profileName: profileName.trim() || 'default' }
          : { useCurrentProfile: true }),
        startPolicy: startIfNeeded && canStart ? 'start-if-needed' : 'require-running'
      })
      if ('staleInputs' in result) {
        inputs.setValues({})
        retry()
        toast({ title: 'Could not run workflow', description: staleRunInputsMessage, variant: 'danger' })
        return
      }
      // A caller that opens the run already shows its status, so the toast is only for callers that stay put.
      if (onRunStarted) onRunStarted(result, selectedWorkflow.name)
      else
        toast({
          title: 'Workflow queued',
          description: `Run ${result.id.slice(0, 8)} was added to the queue.`,
          variant: 'success'
        })
      setOpen(false)
    } catch (error) {
      toast({
        title: 'Could not run workflow',
        ...failureToastFields(error, 'Check run history before starting the workflow again.'),
        variant: 'danger'
      })
    } finally {
      mutationPending.current = false
      setRunning(false)
    }
  }

  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant='secondary'
            onClick={() => setOpen(true)}
          >
            <IconSchema className='size-4' />
            Run workflow
          </Button>
        </TooltipTrigger>
        <TooltipContent>Run workflow</TooltipContent>
      </Tooltip>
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
            <DialogTitle>Run workflow</DialogTitle>
            <DialogDescription>Select a workflow and runtime profile for this app.</DialogDescription>
          </DialogHeader>
          <fieldset
            disabled={running}
            className='grid min-w-0 gap-4'
          >
            <FormField
              label='Workflow'
              layout='vertical'
            >
              <SingleSelectCombobox
                value={selectedWorkflow?.id ?? ''}
                disabled={running || !automations?.length}
                onValueChange={id => {
                  setAutomationId(id)
                  inputs.setValues({})
                }}
                placeholder='Search workflows'
                options={automations?.map(workflow => ({ value: workflow.id, label: workflow.name })) ?? []}
              />
            </FormField>
            <WorkflowRunInputs
              inputs={selectedWorkflow?.inputs}
              configuredSecrets={selectedWorkflow?.configuredSecrets}
              values={inputs.values}
              onChange={inputs.setValues}
            />
            {loadError ? (
              <Notice tone='danger'>{getDisplayErrorMessage(loadError, 'Could not load workflows.')}</Notice>
            ) : null}
            {loading && !automations?.length ? (
              <p
                role='status'
                className='text-sm text-foreground-muted'
              >
                Loading workflows…
              </p>
            ) : null}
            {!loading && !loadError && initialWorkflowId && !!automations?.length && !selectedWorkflow ? (
              <Notice>The requested workflow is unavailable. Choose another workflow.</Notice>
            ) : null}
            {!loading && !loadError && automations?.length === 0 ? (
              <p className='text-sm text-foreground-muted'>
                No workflows are available. Create a workflow or ask its owner for access.
              </p>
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
              label='Start app if needed'
              description='Start a stopped app before running the workflow. Otherwise, the app must already be running.'
              layout='vertical'
            >
              <Switch
                checked={startIfNeeded && canStart}
                disabled={running || !canStart}
                onCheckedChange={setStartIfNeeded}
              />
            </FormField>
          </fieldset>
          <DialogFooter>
            <SaveWorkflowShortcut
              disabled={running}
              canStart={canStart}
              canPinProfile={canPinProfile}
              prefill={
                selectedWorkflow && {
                  name: selectedWorkflow.name.slice(0, 60),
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
                Retry
              </Button>
            ) : null}
            <Button
              ref={cancelButton}
              type='button'
              variant='secondary'
              disabled={running}
              onClick={() => setOpen(false)}
            >
              Cancel
            </Button>
            <MutationButton
              animate
              disabled={!selectedWorkflow}
              pending={running}
              pendingLabel='Queuing…'
              onClick={() => void run()}
            >
              <IconPlayerPlay className='size-4' />
              Run workflow
            </MutationButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
