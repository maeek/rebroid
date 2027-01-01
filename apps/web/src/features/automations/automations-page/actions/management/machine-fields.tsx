'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { ResourcePicker } from '@/shared/ui/resource-picker/resource-picker'
import { isBinding } from '@/shared/ui/resource-picker/use-workflow-resources'
import { useFormState } from './form-context'
import { isRecord, without, type Path } from './management-schema'
import { ChoiceControl } from './plain-fields'
import { idOfRef, useWorkflowObjects } from './workflow-objects'
import type { BindingValue } from '@/shared/contracts/workflow-resources'
import type { ManagedKind, ManagedRef } from '@rebroid/core/automation/management/action'

const machineKinds = [
  'android-device',
  'connected-phone',
  'virtual-machine',
  'container-workspace',
  'container'
] as const satisfies readonly ManagedKind[]
type MachineKind = (typeof machineKinds)[number]

const kindsOfTargets: Readonly<Record<string, MachineKind>> = {
  device: 'android-device',
  managed: 'android-device',
  external: 'connected-phone',
  'virtual-machine': 'virtual-machine',
  'container-workspace': 'container-workspace',
  container: 'container'
}

/** How a shortcut names its machine: a device is one of Rebroid or an external one. */
const shortcutTarget = (kind: MachineKind, ref: ManagedRef, before: unknown) => {
  const target = without({ ...ref }, 'label')
  const id = idOfRef(ref)
  if (kind === 'connected-phone') return { kind: 'external', targetDeviceId: id }
  if (kind !== 'android-device') return target
  const kept = isRecord(before) && before.kind === 'managed' ? before : undefined
  return {
    kind: 'managed',
    targetDeviceId: id,
    startPolicy: kept?.startPolicy ?? 'start-if-needed',
    profile: kept?.profile ?? { binding: 'current' }
  }
}

const refOfTarget = (value: unknown): ManagedRef | BindingValue | undefined => {
  if (!isRecord(value) || value.kind === 'none') return undefined
  if (typeof value.targetDeviceId === 'string') return { kind: 'device', id: value.targetDeviceId }
  return value as ManagedRef | BindingValue
}

/**
 * The machine of a schedule, a webhook, a shortcut or another workflow. It can be of any kind, so the kind comes first.
 */
export function MachineControl({
  path,
  value,
  onChange,
  required,
  purpose
}: {
  path: Path
  value: unknown
  onChange: (next: unknown) => void
  required: boolean
  purpose: 'target' | 'shortcut' | 'run'
}) {
  const t = useTranslations('managementSteps')
  const { command, text, stepOptions } = useFormState()
  const stored = refOfTarget(value)
  const storedKind = isRecord(value) && typeof value.kind === 'string' ? kindsOfTargets[value.kind] : undefined
  const [chosenKind, setChosenKind] = useState<MachineKind | undefined>(storedKind)
  const isBound = stored !== undefined && isBinding(stored)
  const kind = chosenKind ?? storedKind ?? (isBound ? 'virtual-machine' : undefined)
  const objects = useWorkflowObjects(kind ?? 'virtual-machine', stepOptions, false)
  const noMachine = purpose === 'shortcut' ? { kind: 'none' } : undefined
  const canBeNone = purpose === 'shortcut' || !required
  return (
    <div
      className='grid min-w-0 gap-4'
      data-wide
    >
      <FormField
        layout='vertical'
        label={text.field(command.uses, path) ?? t('form.machine')}
        description={text.help(command.uses, path)}
        required={required}
      >
        <ChoiceControl
          choices={machineKinds.map(item => ({ value: item, label: t(`kind.${item}.name`) }))}
          value={kind}
          unset={canBeNone ? t('form.machineNone') : undefined}
          placeholder={t('form.kindOfMachine')}
          onChange={next => {
            setChosenKind(machineKinds.find(item => item === next))
            onChange(next === undefined ? noMachine : undefined)
          }}
        />
      </FormField>
      {kind ? (
        <FormField
          layout='vertical'
          label={t(`kind.${kind}.name`)}
          required
        >
          <ResourcePicker
            // Each kind has a list of its own.
            key={kind}
            kind={kind}
            uses={command.uses}
            value={stored}
            fromWorkflow={purpose === 'run' ? objects.single : []}
            onChange={next => {
              if (isBinding(next) || purpose === 'run') return onChange(next)
              const target = without({ ...next }, 'label')
              onChange(purpose === 'shortcut' ? shortcutTarget(kind, next, value) : target)
            }}
          />
        </FormField>
      ) : null}
      {purpose === 'shortcut' && isRecord(value) && value.kind === 'managed' ? (
        <ShortcutStart
          value={value}
          onChange={onChange}
        />
      ) : null}
    </div>
  )
}

/** How a shortcut treats its Android device: whether it may start it, and with which profile. */
function ShortcutStart({
  value,
  onChange
}: {
  value: Readonly<Record<string, unknown>>
  onChange: (next: unknown) => void
}) {
  const t = useTranslations('managementSteps')
  const { command, text } = useFormState()
  const option = (field: string, choice: string) => ({
    value: choice,
    label: text.option(command.uses, [field], choice) ?? choice
  })
  const profile = isRecord(value.profile) ? value.profile : {}
  const isPinned = profile.binding === 'pinned'
  const mode = profile.profileMode === 'temporary' ? 'temporary' : 'persistent'
  return (
    <>
      <FormField
        layout='vertical'
        label={text.field(command.uses, ['startPolicy']) ?? ''}
      >
        <ChoiceControl
          choices={[option('startPolicy', 'start-if-needed'), option('startPolicy', 'require-running')]}
          value={typeof value.startPolicy === 'string' ? value.startPolicy : undefined}
          onChange={startPolicy => onChange({ ...value, startPolicy })}
        />
      </FormField>
      <FormField
        layout='vertical'
        label={text.field(command.uses, ['profileMode']) ?? ''}
      >
        <ChoiceControl
          choices={[option('profileMode', 'persistent'), option('profileMode', 'temporary')]}
          value={isPinned ? mode : undefined}
          unset={t('form.activeProfile')}
          onChange={profileMode =>
            onChange({
              ...value,
              profile: profileMode
                ? { binding: 'pinned', profileMode, profileName: profile.profileName ?? 'default' }
                : { binding: 'current' }
            })
          }
        />
      </FormField>
    </>
  )
}
