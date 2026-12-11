'use client'

import { useState } from 'react'
import { maxWorkflowInputValueLength } from '@rebroid/core/automation/workflow-inputs'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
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

export function listenerBindings(inputs: Declaration[], draft: BindingDraft, listener?: WebhookListener) {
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
  return { mappings, values, ...(Object.keys(secretChanges).length ? { secretChanges } : {}) }
}

/** A JSON Pointer is empty (the whole body) or starts with a slash. */
const pointerIssue = (value: string) =>
  value === '' || value.startsWith('/') ? '' : 'Start the pointer with “/”, for example /' + value + '.'

/** The first problem that would make the orchestrator reject these bindings. */
export function bindingIssue(workflow: AutomationOption, draft: BindingDraft, listener?: WebhookListener) {
  const inputs = workflow.inputs ?? []
  for (const input of inputs) {
    const row = Object.hasOwn(draft, input.key) ? draft[input.key] : emptyBinding
    if (row.source === 'payload' && pointerIssue(row.value)) return `Fix the request body pointer for “${input.key}”.`
  }
  const bindings = listenerBindings(inputs, draft, listener)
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
  return missing ? 'Choose a source for required input “' + missing.key + '”.' : ''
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
  const [removing, setRemoving] = useState<string | null>(null)
  const inputs = workflow.inputs ?? []
  if (!inputs.length) return null
  const change = (key: string, patch: Binding) => onChange({ ...draft, [key]: patch })
  return (
    <fieldset className='grid gap-4'>
      <legend className='mb-2 font-medium'>Input bindings</legend>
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
              label={input.key + ' source'}
              description={input.required ? 'Required input' : 'Optional input'}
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
                  <SelectItem value='workflow'>{hasDefault ? 'Workflow default' : 'Unbound'}</SelectItem>
                  <SelectItem value='payload'>Request body</SelectItem>
                  <SelectItem value='saved'>{secret ? 'Saved secret' : 'Saved text'}</SelectItem>
                </SelectContent>
              </Select>
            </FormField>
            {row.source === 'payload' && (
              <FormField
                layout='vertical'
                label={input.key + ' JSON Pointer'}
                description='An empty pointer selects the whole JSON body.'
                error={pointerIssue(row.value) || undefined}
              >
                <Input
                  name={'pointer-' + input.key}
                  maxLength={512}
                  value={row.value}
                  spellCheck={false}
                  autoComplete='off'
                  placeholder='/release/tag'
                  onChange={event => change(input.key, { ...row, value: event.target.value })}
                />
              </FormField>
            )}
            {row.source === 'saved' &&
              (keepSaved ? (
                <div className='flex flex-wrap items-center gap-2'>
                  <span className='text-sm'>Secret saved</span>
                  <Button
                    type='button'
                    variant='secondary'
                    size='sm'
                    onClick={() => change(input.key, { ...row, replace: true })}
                  >
                    Replace secret
                  </Button>
                  <Button
                    type='button'
                    variant='danger-ghost'
                    size='sm'
                    onClick={() => setRemoving(input.key)}
                  >
                    Remove secret
                  </Button>
                </div>
              ) : (
                <FormField
                  layout='vertical'
                  label={input.key + (secret ? ' secret' : ' text')}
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
                Keep saved secret
              </Button>
            )}
          </div>
        )
      })}
      <ConfirmMutationDialog
        open={removing !== null}
        title='Remove saved secret?'
        description={'Saving this listener will remove its saved value for ' + (removing ?? 'this input') + '.'}
        confirmLabel='Remove secret'
        pendingLabel='Removing…'
        onConfirm={() => {
          if (removing) change(removing, emptyBinding)
          setRemoving(null)
        }}
        onOpenChange={open => {
          if (!open) setRemoving(null)
        }}
      />
    </fieldset>
  )
}
