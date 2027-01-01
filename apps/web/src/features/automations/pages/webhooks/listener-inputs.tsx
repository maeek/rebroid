'use client'

import { useRef, useState } from 'react'
import { maxWorkflowInputValueLength } from '@rebroid/core/automation/workflow-inputs'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { hasPickedObjects, ResourceInputField } from '@/shared/ui/automation/resource-input-field'
import { WorkflowDataLossList } from '@/shared/ui/automation/workflow-data-loss'
import type { AutomationOption } from '@/shared/contracts/automation'
import type { WebhookListener } from '@/shared/contracts/webhooks'

type Declaration = NonNullable<AutomationOption['inputs']>[number]
type BindingSource = 'workflow' | 'payload' | 'saved'
type Binding = { source: BindingSource; value: string; replace: boolean }
type BindingDraft = Record<string, Binding>
const emptyBinding: Binding = { source: 'workflow', value: '', replace: false }

export function listenerDraft(listener?: WebhookListener): BindingDraft {
  const draft = Object.create(null) as BindingDraft
  for (const [key, value] of Object.entries(listener?.mappings ?? {}))
    draft[key] = { source: 'payload', value, replace: false }
  for (const [key, value] of Object.entries(listener?.values ?? {}))
    draft[key] = { source: 'saved', value, replace: false }
  for (const key of listener?.configuredSecrets ?? []) draft[key] = { source: 'saved', value: '', replace: false }
  return draft
}

/** An object is always picked here. A delivery can only fill in texts. */
const pickedObjects = (workflow: AutomationOption, draft: BindingDraft) =>
  Object.fromEntries(
    (workflow.resourceInputs ?? []).flatMap(({ key }) =>
      Object.hasOwn(draft, key) && draft[key].source === 'saved' ? [[key, draft[key].value]] : []
    )
  )

export function listenerBindings(workflow: AutomationOption, draft: BindingDraft, listener?: WebhookListener) {
  const inputs: Declaration[] = workflow.inputs ?? []
  const mappings = Object.create(null) as Record<string, string>
  const values = Object.create(null) as Record<string, string>
  const secretChanges = Object.create(null) as Record<string, string | null>
  for (const input of inputs) {
    const row = Object.hasOwn(draft, input.key) ? draft[input.key] : emptyBinding
    const saved = listener?.configuredSecrets.includes(input.key)
    if (row.source === 'payload') mappings[input.key] = row.value
    if (row.source === 'saved' && input.type === 'text') values[input.key] = row.value
    if (input.type === 'secret') {
      if (row.source === 'saved' && (row.replace || !saved)) secretChanges[input.key] = row.value
      if (row.source !== 'saved' && saved) secretChanges[input.key] = null
    }
  }
  // Copied into plain objects: a Server Action does not receive one without a prototype.
  return {
    mappings: { ...mappings },
    values: { ...values, ...pickedObjects(workflow, draft) },
    ...(Object.keys(secretChanges).length > 0 && { secretChanges: { ...secretChanges } })
  }
}

/** A JSON Pointer is empty (the whole body) or starts with a slash. */
const validPointer = (value: string) => value === '' || value.startsWith('/')

export type BindingIssue = { kind: 'pointer' | 'required'; key: string }

/** Explains a binding issue in the active language. */
export function useBindingIssueText() {
  const t = useTranslations('automationPages.webhooks.listener')
  return (issue: BindingIssue) =>
    issue.kind === 'pointer' ? t('pointerIssue', { key: issue.key }) : t('requiredIssue', { key: issue.key })
}

/** The first problem that would make the orchestrator reject these bindings. */
export function bindingIssue(
  workflow: AutomationOption,
  draft: BindingDraft,
  listener?: WebhookListener
): BindingIssue | null {
  const inputs = workflow.inputs ?? []
  for (const input of inputs) {
    const row = Object.hasOwn(draft, input.key) ? draft[input.key] : emptyBinding
    if (row.source === 'payload' && !validPointer(row.value)) return { kind: 'pointer', key: input.key }
  }
  const bindings = listenerBindings(workflow, draft, listener)
  const missing = inputs.find(input => {
    if (!input.required || input.default !== undefined || workflow.configuredSecrets?.includes(input.key)) return false
    const hasSaved = listener?.configuredSecrets.includes(input.key) && bindings.secretChanges?.[input.key] !== null
    return (
      !hasSaved &&
      !bindings.secretChanges?.[input.key] &&
      !Object.hasOwn(bindings.mappings, input.key) &&
      !Object.hasOwn(bindings.values, input.key)
    )
  })
  const unpicked = workflow.resourceInputs?.find(input => !hasPickedObjects([input], bindings.values))
  const empty = unpicked ?? missing
  return empty ? { kind: 'required', key: empty.key } : null
}

export function ListenerInputs({
  workflow,
  listener,
  draft,
  onChange
}: {
  workflow: AutomationOption
  listener?: WebhookListener
  draft: BindingDraft
  onChange: (draft: BindingDraft) => void
}) {
  const t = useTranslations('automationPages.webhooks.bindings')
  const [removing, setRemoving] = useState<string | null>(null)
  const fields = useRef<HTMLFieldSetElement>(null)
  const removeButton = useRef<HTMLButtonElement>(null)
  const inputs = workflow.inputs ?? []
  const change = (key: string, patch: Binding) => onChange({ ...draft, [key]: patch })
  return (
    <>
      {workflow.resourceInputs?.map(input => (
        <ResourceInputField
          key={input.key}
          input={input}
          value={Object.hasOwn(draft, input.key) ? draft[input.key].value : undefined}
          onChange={value => change(input.key, { source: 'saved', value, replace: false })}
        />
      ))}
      {inputs.length > 0 ? (
        <fieldset
          ref={fields}
          className='grid gap-4'
        >
          <legend className='mb-2 font-medium'>{t('legend')}</legend>
          {inputs.map(input => {
            const row = Object.hasOwn(draft, input.key) ? draft[input.key] : emptyBinding
            const secret = input.type === 'secret'
            const keepSaved = Boolean(
              secret && listener?.configuredSecrets.includes(input.key) && row.source === 'saved' && !row.replace
            )
            const hasDefault = secret ? workflow.configuredSecrets?.includes(input.key) : input.default !== undefined
            return (
              <div
                key={input.key}
                className='grid gap-2'
              >
                <FormField
                  layout='vertical'
                  label={t('source', { key: input.key })}
                  description={input.required ? t('required') : t('optional')}
                >
                  <Select
                    value={row.source}
                    disabled={secret && listener?.configuredSecrets.includes(input.key) && row.source === 'saved'}
                    onValueChange={(source: BindingSource) =>
                      change(input.key, { source, value: '', replace: source === 'saved' && secret })
                    }
                  >
                    <SelectTrigger className='w-full'>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value='workflow'>{hasDefault ? t('workflowDefault') : t('unbound')}</SelectItem>
                      <SelectItem value='payload'>{t('requestBody')}</SelectItem>
                      <SelectItem value='saved'>{secret ? t('savedSecret') : t('savedText')}</SelectItem>
                    </SelectContent>
                  </Select>
                </FormField>
                {row.source === 'payload' && (
                  <FormField
                    layout='vertical'
                    label={t('pointer', { key: input.key })}
                    description={t('pointerHint')}
                    error={validPointer(row.value) ? undefined : t('pointerFormat', { example: '/' + row.value })}
                  >
                    <Input
                      name={'pointer-' + input.key}
                      maxLength={512}
                      value={row.value}
                      spellCheck={false}
                      autoComplete='off'
                      placeholder={'/release/tag'}
                      onChange={event => change(input.key, { ...row, value: event.target.value })}
                    />
                  </FormField>
                )}
                {row.source === 'saved' &&
                  (keepSaved ? (
                    <div className='flex flex-wrap items-center gap-2'>
                      <span className='text-sm'>{t('secretSaved')}</span>
                      <Button
                        type='button'
                        variant='secondary'
                        size='sm'
                        onClick={() => change(input.key, { ...row, replace: true })}
                      >
                        {t('replaceSecret')}
                      </Button>
                      <Button
                        type='button'
                        variant='danger-ghost'
                        size='sm'
                        onClick={event => {
                          removeButton.current = event.currentTarget
                          setRemoving(input.key)
                        }}
                      >
                        {t('removeSecret')}
                      </Button>
                    </div>
                  ) : (
                    <FormField
                      layout='vertical'
                      label={secret ? t('secretValue', { key: input.key }) : t('textValue', { key: input.key })}
                    >
                      <Input
                        name={'value-' + input.key}
                        type={secret ? 'password' : 'text'}
                        required={secret}
                        maxLength={maxWorkflowInputValueLength}
                        autoComplete={secret ? 'new-password' : 'off'}
                        spellCheck={!secret}
                        value={row.value}
                        onChange={event => change(input.key, { ...row, value: event.target.value })}
                      />
                    </FormField>
                  ))}
                {secret && row.replace && listener?.configuredSecrets.includes(input.key) && (
                  <Button
                    type='button'
                    variant='secondary'
                    size='sm'
                    className='justify-self-start'
                    onClick={() => change(input.key, { ...row, replace: false, value: '' })}
                  >
                    {t('keepSecret')}
                  </Button>
                )}
              </div>
            )
          })}
          <ConfirmMutationDialog
            open={removing !== null}
            title={t('removeTitle')}
            description={removing ? t('removeDescription', { key: removing }) : undefined}
            confirmLabel={t('removeSecret')}
            pendingLabel={t('removing')}
            // A removed secret takes its button with it. The first input gets the focus then.
            finalFocus={() => (removeButton.current?.isConnected ? removeButton.current : fields.current)}
            onConfirm={() => {
              if (removing) change(removing, emptyBinding)
              setRemoving(null)
            }}
            onOpenChange={open => {
              if (!open) setRemoving(null)
            }}
          />
        </fieldset>
      ) : null}
      <WorkflowDataLossList
        unattended
        losesData={workflow.losesData}
      />
    </>
  )
}
