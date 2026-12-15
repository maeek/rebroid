'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import { Switch } from '@/components/ui/switch'
import { ApplicationProfileSelect } from '@/shared/ui/application-profile/application-profile-select'
import {
  triggerApplicationOption,
  type TriggerApplication
} from '../../automations-page/triggers/automation-trigger-resource-options'
import {
  appProfileMode,
  appProfileName,
  appSavedProfiles
} from '../../automations-page/triggers/automation-trigger-utils'
import type { ApplicationProfileMode } from '@/shared/contracts/application'

/** Device, start policy and profile choices for a new webhook listener. */
export function useListenerTarget(targets: TriggerApplication[]) {
  const [deviceId, setDeviceId] = useState('')
  const [start, setStart] = useState(false)
  const [pinProfile, setPinProfile] = useState(false)
  const [mode, setMode] = useState<ApplicationProfileMode>('persistent')
  const [name, setName] = useState('default')
  const device = targets.find(item => item.id === deviceId)
  const managed = Boolean(device && 'storage' in device)
  function select(id: string) {
    const target = targets.find(item => item.id === id)
    setDeviceId(id)
    setStart(false)
    setPinProfile(false)
    setMode(appProfileMode(target))
    setName(appProfileName(target))
  }
  return {
    deviceId,
    device,
    managed,
    start,
    setStart,
    pinProfile,
    setPinProfile,
    mode,
    setMode,
    name,
    setName,
    select,
    /** Fields the orchestrator expects for this target. */
    request: () => ({
      targetDeviceId: deviceId,
      startPolicy: managed && start ? ('start-if-needed' as const) : ('require-running' as const),
      ...(managed && pinProfile ? { profileMode: mode, ...(mode === 'persistent' ? { profileName: name } : {}) } : {})
    })
  }
}

export type ListenerTarget = ReturnType<typeof useListenerTarget>

export function ListenerTargetFields({
  target,
  targets,
  canStart,
  canSwitchProfile
}: {
  target: ListenerTarget
  targets: TriggerApplication[]
  canStart: boolean
  canSwitchProfile: boolean
}) {
  const tOptions = useTranslations('automationTriggers.options')
  const { device, managed } = target
  return (
    <>
      <FormField
        layout='vertical'
        label='Target device'
        required
      >
        <SingleSelectCombobox
          options={targets.map(triggerApplicationOption(tOptions))}
          value={target.deviceId}
          onValueChange={target.select}
          placeholder='Choose a device'
        />
      </FormField>
      {device && !managed && (
        <p className='text-sm text-foreground-muted'>
          This device needs a verified connection when the delivery arrives, unless you let workflows connect it.
        </p>
      )}
      {managed && canStart && (
        <FormField
          layout='horizontal'
          label='Start app if needed'
        >
          <Switch
            checked={target.start}
            onCheckedChange={target.setStart}
          />
        </FormField>
      )}
      {managed && canSwitchProfile && (
        <FormField
          layout='horizontal'
          label='Choose a profile'
        >
          <Switch
            checked={target.pinProfile}
            onCheckedChange={target.setPinProfile}
          />
        </FormField>
      )}
      {device && managed && target.pinProfile && (
        <ApplicationProfileSelect
          mode={target.mode}
          name={target.name}
          savedProfiles={appSavedProfiles(device)}
          onModeChange={target.setMode}
          onNameChange={target.setName}
        />
      )}
    </>
  )
}
