'use client'

import { useState } from 'react'
import { machineTypeTargets } from '@rebroid/core/automation/machine-types'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { fieldValuesEqual } from '@/components/ui/field-changes'
import { FormField } from '@/components/ui/form-field'
import { Notice } from '@/components/ui/notice'
import { Switch } from '@/components/ui/switch'
import { isUnread } from '@/shared/model/workflows/missing-machines'
import {
  isDevice,
  machinesByTarget,
  machineTarget,
  workflowMachineKey,
  workflowMachineType,
  workflowTargetKey
} from '@/shared/model/workflows/workflow-machine'
import { ApplicationProfileSelect } from '@/shared/ui/application-profile/application-profile-select'
import { useMachineIssue } from '@/shared/ui/automation/use-machine-issue'
import { canRunOnMachine, NoMachines, WorkflowMachineField } from '@/shared/ui/automation/workflow-target-field'
import {
  appProfileMode,
  appProfileName,
  appSavedProfiles
} from '../../automations-page/triggers/automation-trigger-utils'
import { scheduleMachines } from '../../automations-page/triggers/schedule-machines'
import type { TriggerApplication } from '../../automations-page/triggers/automation-trigger-resource-options'
import type { ScheduleMachine } from '../../automations-page/triggers/automation-trigger-types'
import type { ApplicationProfileMode } from '@/shared/contracts/application'
import type { AutomationOption, MissingMachines, WorkflowRunMachine } from '@/shared/contracts/automation'
import type { NewWebhookListener, WebhookListener } from '@/shared/contracts/webhooks'

/** What the machine of a listener is chosen from, and what the account may set on a device. */
export type ListenerMachines = {
  /** The devices of the account. */
  targets: TriggerApplication[]
  hostedMachines: WorkflowRunMachine[]
  missing: MissingMachines
  canStart: boolean
  canSwitchProfile: boolean
}

type MachineChoice = {
  key: string
  start: boolean
  pinProfile: boolean
  mode: ApplicationProfileMode
  name: string
}

const choiceOf = (machine?: ScheduleMachine, saved?: WebhookListener): MachineChoice => ({
  key: machine ? workflowMachineKey(machine) : '',
  start: saved?.startPolicy === 'start-if-needed',
  pinProfile: Boolean(saved?.profileMode),
  mode: saved?.profileMode ?? appProfileMode(machine?.app),
  name: saved?.profileName ?? appProfileName(machine?.app)
})

/** The machine as a listener keeps it. Only a device has a start policy and a profile. */
const machineRequest = (
  machine: ScheduleMachine,
  { start, pinProfile, mode, name }: MachineChoice
): Pick<NewWebhookListener, 'target' | 'startPolicy' | 'profileMode' | 'profileName'> => {
  const target = machineTarget(machine)
  if (!isDevice(machine)) return { target }
  const managed = machine.kind === 'managed'
  return {
    target,
    startPolicy: managed && start ? 'start-if-needed' : 'require-running',
    ...(managed && pinProfile && { profileMode: mode, ...(mode === 'persistent' && { profileName: name }) })
  }
}

/** The machine of a new or saved webhook listener, among those that can run its workflow. */
export function useListenerTarget(
  { targets, hostedMachines, missing, canStart, canSwitchProfile }: ListenerMachines,
  workflow: AutomationOption | undefined,
  saved?: WebhookListener
) {
  const tOptions = useTranslations('automationTriggers.options')
  const [edited, setEdited] = useState<MachineChoice>()
  const machines = scheduleMachines(tOptions, targets, hostedMachines)
  const byKey = (key: string) => machines.find(machine => workflowMachineKey(machine) === key)
  const savedMachine = saved?.target && machinesByTarget(machines).get(workflowTargetKey(saved.target))
  const kept = choiceOf(savedMachine, saved)
  const choice = edited ?? kept
  const ownType = workflow && workflowMachineType(workflow)
  const type = ownType ?? undefined
  const withoutMachine = ownType === null
  const chosen = byKey(choice.key)
  const machine = chosen && canRunOnMachine(chosen, type) ? chosen : undefined
  const request = machine && machineRequest(machine, choice)
  const unchanged = savedMachine && fieldValuesEqual(request, machineRequest(savedMachine, kept))
  // A list that could not be read says nothing about the saved machine, so the inputs can change without it.
  const isUnreadMachine =
    type !== undefined &&
    saved?.target !== undefined &&
    machineTypeTargets[type] === saved.target.kind &&
    !savedMachine &&
    isUnread(missing[type])
  return {
    machines,
    missing,
    canStart,
    canSwitchProfile,
    type,
    withoutMachine,
    saved,
    savedMachine,
    machine,
    choice,
    change: (patch: Partial<MachineChoice>) => setEdited({ ...choice, ...patch }),
    select: (key: string) => setEdited(choiceOf(byKey(key))),
    reset: () => setEdited(undefined),
    ready: withoutMachine || (type !== 'docker' && Boolean(machine || isUnreadMachine)),
    /** What to save about the machine. Nothing while a listener keeps the one it has. */
    request: () => (unchanged ? undefined : request)
  }
}

type ListenerTarget = ReturnType<typeof useListenerTarget>

/** Says that a webhook cannot start this workflow. */
export function NoDockerWebhooks() {
  const t = useTranslations('sharedUi.webhookNoDocker')
  return (
    <Notice
      title={t('title')}
      description={t('description')}
    />
  )
}

export function ListenerTargetFields({ target }: { target: ListenerTarget }) {
  const t = useTranslations('automationPages.webhooks.target')
  const machineIssue = useMachineIssue()
  const router = useRouter()
  const { type, saved, machine, missing, choice, change } = target
  if (target.withoutMachine) return null
  if (type === 'docker') return <NoDockerWebhooks />
  const app = machine?.app
  const managed = machine?.kind === 'managed'
  return (
    <>
      <WorkflowMachineField
        machines={target.machines}
        type={type}
        value={machine ? choice.key : ''}
        onValueChange={target.select}
        missing={missing}
        onRetry={() => router.refresh()}
        error={
          machine ? undefined : machineIssue({ type, target: saved?.target, machine: target.savedMachine, missing })
        }
        empty={<NoMachines type={type} />}
      />
      {machine?.kind === 'external' && <p className='text-sm text-foreground-muted'>{t('externalHint')}</p>}
      {managed && target.canStart && (
        <FormField
          layout='horizontal'
          label={t('start')}
        >
          <Switch
            checked={choice.start}
            onCheckedChange={start => change({ start })}
          />
        </FormField>
      )}
      {managed && target.canSwitchProfile && (
        <FormField
          layout='horizontal'
          label={t('profile')}
        >
          <Switch
            checked={choice.pinProfile}
            onCheckedChange={pinProfile => change({ pinProfile })}
          />
        </FormField>
      )}
      {app && managed && choice.pinProfile && (
        <ApplicationProfileSelect
          mode={choice.mode}
          name={choice.name}
          savedProfiles={appSavedProfiles(app)}
          onModeChange={mode => change({ mode })}
          onNameChange={name => change({ name })}
        />
      )}
    </>
  )
}
