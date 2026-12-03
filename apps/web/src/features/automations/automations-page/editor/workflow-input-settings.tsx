'use client'

import { createContext, useContext, useRef, useState, type ReactNode } from 'react'
import { IconLock, IconPencil, IconPlus, IconVariable } from '@tabler/icons-react'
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
import { FormLoadingContext } from '@/components/ui/form-loading-boundary'
import { Input } from '@/components/ui/input'
import { Section } from '@/components/ui/section'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { parseStepInput } from '../steps/shared/automation-step-utils'
import { visitStepScopes } from '../steps/tree/automation-step-tree'
import {
  WorkflowInputDeclarationsContext,
  WorkflowVariableCreationContext
} from '../steps/value-ref/automation-input-bindings'
import { maxWorkflowInputs, workflowInputKey } from '../steps/value-ref/workflow-input-key'
import { SavedSecretField } from './saved-secret-field'
import type { AutomationStepForm } from './builder-utils'
import type { WorkflowInputEdit } from './use-automation-editor-history'
import type { WorkflowInputDeclaration } from '@rebroid/automation-core/definition'

type InputsState = {
  inputs: WorkflowInputDeclaration[]
  configured: string[]
  changes: Record<string, string | null>
  onInputs: WorkflowInputEdit
}

const InputsContext = createContext<InputsState | null>(null)

export function WorkflowInputsProvider({
  children,
  groupEditorChanges,
  ...state
}: InputsState & { children: ReactNode; groupEditorChanges: (edit: () => void) => void }) {
  return (
    <InputsContext.Provider value={state}>
      <WorkflowInputDeclarationsContext.Provider value={state.inputs}>
        <WorkflowVariableCreationContext.Provider
          value={options => (
            <InputDialog
              {...state}
              {...options}
              groupEditorChanges={groupEditorChanges}
            />
          )}
        >
          {children}
        </WorkflowVariableCreationContext.Provider>
      </WorkflowInputDeclarationsContext.Provider>
    </InputsContext.Provider>
  )
}

export function WorkflowInputSettings({ steps }: { steps: AutomationStepForm[] }) {
  const state = useContext(InputsContext)
  const loading = useContext(FormLoadingContext)
  const [editing, setEditing] = useState<{ input?: WorkflowInputDeclaration; stepId?: string } | null>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  const opener = useRef<HTMLButtonElement>(null)

  function edit(input: WorkflowInputDeclaration, button: HTMLButtonElement) {
    let stepId: string | undefined
    visitStepScopes(steps, (step, id) => {
      if (
        step.kind === 'action' &&
        Object.values(parseStepInput(step)).some(value => workflowInputKey(value) === input.key)
      ) {
        stepId = id
        return true
      }
    })
    opener.current = button
    setEditing({ input, stepId })
  }

  if (!state && !loading) return null
  return (
    <Section
      surface='plain'
      title='Workflow inputs'
      headingSpacing='compact'
      titleClassName='items-center'
      className='mb-5 border-b border-surface-border pb-4'
      actions={
        <Button
          ref={addButton}
          type='button'
          size='sm'
          variant='secondary'
          disabled={!state || state.inputs.length >= maxWorkflowInputs}
          onClick={() => {
            opener.current = addButton.current
            setEditing({})
          }}
        >
          <IconPlus aria-hidden />
          Add input
        </Button>
      }
    >
      {!state?.inputs.length ? (
        <div className='relative'>
          <p className={loading ? 'invisible text-sm' : 'text-sm text-foreground-muted'}>
            Add a value that can change between runs, then choose <strong className='font-medium'>Use variable</strong>{' '}
            in a step.
          </p>
          {loading && <Skeleton className='absolute inset-y-0 w-3/4' />}
        </div>
      ) : (
        <ul className='grid min-w-0 gap-1'>
          {state.inputs.map(input => (
            <li key={input.key}>
              <Button
                variant='ghost'
                type='button'
                aria-label={`Edit input ${input.key}`}
                className='h-auto min-h-9 w-full justify-start gap-2 rounded-control bg-surface-band/65 px-3 py-2 text-left touch:min-h-11'
                onClick={event => edit(input, event.currentTarget)}
              >
                {input.type === 'secret' ? (
                  <IconLock
                    aria-hidden
                    className='text-foreground-muted'
                  />
                ) : (
                  <IconVariable
                    aria-hidden
                    className='text-foreground-muted'
                  />
                )}
                <span
                  className='min-w-0 flex-1 truncate font-mono'
                  title={input.key}
                >
                  {input.key}
                </span>
                <span className='text-xs font-normal text-foreground-muted'>
                  {input.type === 'secret' ? 'Secret' : 'Text'}
                  {input.required ? ' · Required' : ''}
                </span>
                <IconPencil
                  aria-hidden
                  className='size-3.5 text-foreground-muted'
                />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {editing && state && (
        <InputDialog
          {...state}
          original={editing.input}
          stepId={editing.stepId}
          allowSecret
          returnFocus={() => (opener.current?.isConnected ? opener.current : addButton.current)}
          onClose={() => setEditing(null)}
        />
      )}
    </Section>
  )
}

function InputDialog({
  original,
  stepId,
  inputs,
  configured,
  changes,
  allowSecret,
  onInputs,
  onClose,
  onCreated,
  groupEditorChanges,
  returnFocus
}: InputsState & {
  original?: WorkflowInputDeclaration
  stepId?: string
  allowSecret: boolean
  onClose: () => void
  onCreated?: (key: string) => void
  groupEditorChanges?: (edit: () => void) => void
  returnFocus: () => HTMLElement | null
}) {
  const [draft, setDraft] = useState<WorkflowInputDeclaration>(original ?? { key: '', type: 'text' })
  const [secretChange, setSecretChange] = useState(original ? changes[original.key] : undefined)
  const [submitted, setSubmitted] = useState(false)
  const [open, setOpen] = useState(true)
  const keyField = useRef<HTMLInputElement>(null)
  const saved = Boolean(original && configured.includes(original.key))
  const locked = Boolean(stepId || saved)
  const key = draft.key.trim()
  let keyError: string | undefined
  if (!/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(key)) {
    keyError = 'Start with a letter and use only letters, numbers or underscores.'
  } else if (Object.hasOwn(Object.prototype, key)) {
    keyError = 'This key is reserved. Choose another name.'
  } else if (!original && inputs.length >= maxWorkflowInputs) {
    keyError = `A workflow can have up to ${maxWorkflowInputs} inputs.`
  } else if (inputs.some(input => input.key === key && input.key !== original?.key)) {
    keyError = 'This key is already in use.'
  }
  const emptySecret = draft.type === 'secret' && secretChange === ''
  const close = () => setOpen(false)
  const apply = () => {
    setSubmitted(true)
    if (keyError) {
      keyField.current?.focus()
      return
    }
    if (emptySecret) return
    const input = { ...draft, key }
    const declarations = original ? inputs.map(item => (item.key === original.key ? input : item)) : [...inputs, input]
    const nextSecret = draft.type === 'secret' ? secretChange : undefined
    const applyChanges = () => {
      if (changes[key] !== nextSecret) onInputs(declarations, { key, value: nextSecret })
      else onInputs(declarations)
      onCreated?.(key)
    }
    if (groupEditorChanges) groupEditorChanges(applyChanges)
    else applyChanges()
    close()
  }
  const remove = () => {
    if (!original) return
    onInputs(inputs.filter(input => input.key !== original.key))
    close()
  }
  const keyHint =
    [
      saved && 'Removing this input also deletes its saved secret when you save the workflow.',
      stepId && `Step “${stepId}” uses this input. Remove its bindings before changing or removing the input.`
    ]
      .filter(Boolean)
      .join(' ') || 'Used by steps, API callers and triggers.'
  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      onOpenChangeComplete={visible => {
        if (!visible) onClose()
      }}
    >
      <DialogContent
        data-editor-dialog=''
        data-workflow-inputs=''
        initialFocus={keyField}
        finalFocus={returnFocus}
        showCloseButton={false}
      >
        <DialogHeader>
          <DialogTitle>{original ? 'Edit workflow input' : 'Add workflow input'}</DialogTitle>
          <DialogDescription>Changes take effect when you save the workflow.</DialogDescription>
        </DialogHeader>
        <form
          className='grid gap-4'
          noValidate
          onSubmit={event => {
            event.preventDefault()
            apply()
          }}
        >
          <FormField
            label='Input key'
            layout='vertical'
            hint={keyHint}
            error={submitted ? keyError : undefined}
          >
            <Input
              ref={keyField}
              readOnly={locked}
              value={draft.key}
              required
              placeholder='releaseName'
              maxLength={64}
              autoComplete='off'
              spellCheck={false}
              onChange={event => setDraft({ ...draft, key: event.target.value })}
            />
          </FormField>
          <FormField
            label='Input type'
            hint={!allowSecret ? 'This step field accepts text inputs.' : undefined}
            layout='vertical'
            contentClassName='items-stretch'
          >
            <Select
              value={draft.type}
              disabled={locked || !allowSecret}
              onValueChange={(type: 'text' | 'secret') => {
                setDraft({ ...draft, type, default: undefined })
                setSecretChange(undefined)
              }}
            >
              <SelectTrigger
                aria-label='Input type'
                className='w-full'
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value='text'>Text</SelectItem>
                <SelectItem value='secret'>Secret</SelectItem>
              </SelectContent>
            </Select>
          </FormField>
          {draft.type === 'text' ? (
            <FormField
              label='Default value'
              layout='vertical'
            >
              <Input
                value={draft.default ?? ''}
                maxLength={4096}
                onChange={event => setDraft({ ...draft, default: event.target.value || undefined })}
              />
            </FormField>
          ) : (
            <SavedSecretField
              label={key || 'Input'}
              saved={saved}
              change={secretChange}
              onChange={setSecretChange}
              error={submitted && emptySecret ? 'Enter a secret or undo the change.' : undefined}
            />
          )}
          <FormField
            label='Required at run time'
            layout='horizontal'
          >
            <Switch
              checked={Boolean(draft.required)}
              onCheckedChange={required => setDraft({ ...draft, required })}
            />
          </FormField>
          <DialogFooter>
            {original && (
              <Button
                type='button'
                variant='danger-ghost'
                className='me-auto'
                disabled={Boolean(stepId)}
                onClick={remove}
              >
                Remove input
              </Button>
            )}
            <Button
              type='button'
              variant='ghost'
              onClick={close}
            >
              Cancel
            </Button>
            <Button type='submit'>{original ? 'Apply changes' : 'Add input'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
