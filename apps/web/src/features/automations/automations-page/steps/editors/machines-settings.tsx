'use client'

import { useMemo } from 'react'
import {
  machineTypeTargets,
  workflowMachineTypes,
  type WorkflowMachineType
} from '@rebroid/core/automation/machine-types'
import {
  managedKinds,
  managedKindTargets,
  type ManagedKind,
  type ManagedRef
} from '@rebroid/core/automation/management/action'
import { isSameRef } from '@rebroid/core/automation/management/ref'
import { IconMessageQuestion } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { FormField } from '@/components/ui/form-field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { machineTypeWord } from '@/shared/model/workflows/workflow-machine'
import { ResourceListPicker } from '@/shared/ui/resource-picker/resource-list-picker'
import { useWorkflowResources } from '@/shared/ui/resource-picker/use-workflow-resources'
import { useAskAtRun } from '../shared/ask-at-run-context'
import { resultsOf } from '../shared/step-results'
import type { AutomationMachinesStepForm, AutomationStepForm } from '../../editor/step-form'
import type { ValueSource } from '../shared/step-values'
import type { BindingValue } from '@/shared/contracts/workflow-resources'
import type { ResourceOption } from '@/shared/ui/resource-picker/resource-picker'
import type { AutomationValueRef } from '@rebroid/core/automation/definition'

type Chosen = ManagedRef | BindingValue

/** The kinds of object that are machines of a type. Android has those that Rebroid runs and connected phones. */
const kindsOf = (type: WorkflowMachineType): ManagedKind[] =>
  managedKinds.filter(kind => managedKindTargets[kind] === machineTypeTargets[type])

const bindingOf = (on: AutomationValueRef): BindingValue =>
  on.source === 'input'
    ? { $input: on.key }
    : { $ref: on as Exclude<AutomationValueRef, { source: 'input' | 'literal' }> }

const isRef = (value: Chosen): value is ManagedRef => !('$input' in value) && !('$ref' in value)

type PickerProps = {
  kind: ManagedKind
  chosen: readonly ManagedRef[]
  /** Where the machines come from when the run gives them. */
  bound: BindingValue | undefined
  wholeLists: readonly ResourceOption[]
  onChoose: (refs: readonly ManagedRef[]) => void
  onBind: (value: BindingValue) => void
}

function MachinesPicker({ kind, chosen, bound, wholeLists, onChoose, onBind }: PickerProps) {
  return (
    <ResourceListPicker
      kind={kind}
      value={bound ?? chosen}
      fromWorkflow={[]}
      wholeLists={wholeLists}
      onChange={next => {
        if (next && !Array.isArray(next)) onBind(next)
        else onChoose((next ?? []).filter(isRef))
      }}
    />
  )
}

/** Android devices and connected phones are lists of their own, and one list in the block. */
function DevicesPicker({ chosen, wholeLists, onChoose, ...picker }: PickerProps) {
  const phones = useWorkflowResources({ kind: 'connected-phone' }).found?.items ?? []
  const isPhone = (ref: ManagedRef) => phones.some(item => isSameRef('connected-phone', item.ref, ref))
  const phonesChosen = chosen.filter(isPhone)
  const devicesChosen = chosen.filter(ref => !phonesChosen.includes(ref))
  return (
    <>
      <MachinesPicker
        {...picker}
        chosen={devicesChosen}
        wholeLists={chosen.length > 0 ? [] : wholeLists}
        onChoose={refs => onChoose([...refs, ...phonesChosen])}
      />
      {picker.bound || phones.length === 0 ? null : (
        <MachinesPicker
          {...picker}
          kind='connected-phone'
          chosen={phonesChosen}
          wholeLists={[]}
          onChoose={refs => onChoose([...devicesChosen, ...refs])}
        />
      )}
    </>
  )
}

/** On which machines a block runs its steps, and what happens when one of them is busy or fails. */
export function MachinesSettings({
  step,
  values,
  titleOf,
  onChange
}: {
  step: AutomationMachinesStepForm
  /** What earlier steps give. */
  values: ReadonlyMap<string, ValueSource> | undefined
  titleOf: (step: AutomationStepForm) => string
  onChange: (step: AutomationStepForm) => void
}) {
  const t = useTranslations('automationSteps.machinesSettings')
  const typeName = useTranslations('sharedUi.machineType')
  const resourceText = useTranslations('managementSteps.resource')
  const { machineType, on } = step
  const kinds = useMemo(() => kindsOf(machineType), [machineType])
  const [kind] = kinds
  const { inputs, ask } = useAskAtRun(kind)
  const patch = (next: Partial<AutomationMachinesStepForm>) => onChange({ ...step, ...next })

  const results = useMemo(
    () => resultsOf(values, titleOf, output => output.kind !== undefined && kinds.includes(output.kind)),
    [kinds, titleOf, values]
  )
  const wholeLists = [
    ...inputs.map(({ key }) => ({ value: { $input: key }, label: key, detail: resourceText('input') })),
    ...results.map(({ value, step: title, output }) => ({
      value: bindingOf(value),
      label: output.label,
      detail: title
    }))
  ]
  const chosen = Array.isArray(on) ? on : []
  const bound = Array.isArray(on) ? undefined : bindingOf(on)

  const picker = {
    kind,
    chosen,
    bound,
    wholeLists,
    onChoose: (refs: readonly ManagedRef[]) => patch({ on: [...refs] }),
    onBind: (value: BindingValue) =>
      patch({ on: '$input' in value ? { source: 'input', key: value.$input } : value.$ref })
  }

  return (
    <div className='grid gap-5'>
      <FormField
        controlId={`${step.clientKey}-type`}
        label={t('type')}
        layout='vertical'
      >
        <Select
          value={machineType}
          onValueChange={next => {
            if (next === machineType) return
            onChange({ ...step, startIfNeeded: undefined, machineType: next, on: [] })
          }}
        >
          <SelectTrigger
            id={`${step.clientKey}-type`}
            className='w-full'
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {workflowMachineTypes.map(type => (
              <SelectItem
                key={type}
                value={type}
              >
                {typeName('name', { type: machineTypeWord(type) })}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </FormField>
      <div data-step-field='on'>
        <FormField
          label={t('machines')}
          layout='vertical'
          hint={t('machinesHint')}
        >
          <div className='grid gap-1.5'>
            {machineType === 'android' ? <DevicesPicker {...picker} /> : <MachinesPicker {...picker} />}
            {chosen.length === 0 && !bound ? (
              <Button
                type='button'
                variant='ghost'
                size='sm'
                className='w-fit'
                onClick={() => ask(t('inputName'), key => patch({ on: { source: 'input', key } }))}
              >
                <IconMessageQuestion aria-hidden />
                {resourceText('askAtRun')}
              </Button>
            ) : null}
          </div>
        </FormField>
      </div>
      {machineType === 'android' ? (
        <FormField
          controlId={`${step.clientKey}-start`}
          label={t('startIfNeeded')}
          layout='horizontal'
        >
          <Switch
            id={`${step.clientKey}-start`}
            checked={step.startIfNeeded ?? false}
            onCheckedChange={startIfNeeded => patch({ startIfNeeded: startIfNeeded || undefined })}
          />
        </FormField>
      ) : null}
      <FormField
        controlId={`${step.clientKey}-busy`}
        label={t('whenBusy')}
        layout='vertical'
      >
        <Select
          value={step.whenBusy ?? 'fail'}
          onValueChange={whenBusy => patch({ whenBusy: whenBusy === 'fail' ? undefined : whenBusy })}
        >
          <SelectTrigger
            id={`${step.clientKey}-busy`}
            className='w-full'
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value='fail'>{t('busy.fail')}</SelectItem>
            <SelectItem value='skip'>{t('busy.skip')}</SelectItem>
          </SelectContent>
        </Select>
      </FormField>
      <FormField
        controlId={`${step.clientKey}-failure`}
        label={t('onMachineFailure')}
        layout='vertical'
      >
        <Select
          value={step.onMachineFailure ?? 'finish'}
          onValueChange={next => patch({ onMachineFailure: next === 'finish' ? undefined : next })}
        >
          <SelectTrigger
            id={`${step.clientKey}-failure`}
            className='w-full'
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value='finish'>{t('failure.finish')}</SelectItem>
            <SelectItem value='stop'>{t('failure.stop')}</SelectItem>
            <SelectItem value='ignore'>{t('failure.ignore')}</SelectItem>
          </SelectContent>
        </Select>
      </FormField>
    </div>
  )
}
