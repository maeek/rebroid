'use client'

import { createContext, useContext, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  machineInputs,
  maxWorkflowInputs,
  maxWorkflowInputValueLength,
  valueInputs,
  workflowInputKeyPattern
} from '@rebroid/core/automation/workflow-inputs'
import { IconPlus } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { DialogHeader } from '@/components/ui/dialog'
import { DialogActions } from '@/components/ui/dialog-actions'
import { FormField } from '@/components/ui/form-field'
import { FormLoadingContext } from '@/components/ui/form-loading-boundary'
import { Input } from '@/components/ui/input'
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogTitle
} from '@/components/ui/responsive-dialog'
import { Section } from '@/components/ui/section'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { machineTypeWord } from '@/shared/model/workflows/workflow-machine'
import { parseStepInput } from '../steps/shared/automation-step-utils'
import { WorkflowMachineTypeContext } from '../steps/shared/workflow-machine-type'
import { visitStepScopes } from '../steps/tree/automation-step-tree'
import {
  WorkflowInputDeclarationsContext,
  WorkflowVariableCreationContext
} from '../steps/value-ref/automation-input-bindings'
import { workflowInputKey } from '../steps/value-ref/workflow-input-key'
import { WorkflowMachineChip, WorkflowVariableChip } from '../steps/value-ref/workflow-variable-chip'
import { ChangeTypeDialog, type ChangeTypeProps } from './change-type-dialog'
import { SavedSecretField } from './saved-secret-field'
import type { AutomationStepForm } from './step-form'
import type { WorkflowInputEdit } from './use-automation-editor-history'
import type { WorkflowInputDeclaration, WorkflowValueInput } from '@rebroid/core/automation/definition'

type InputsState = {
  /** All of them, with the machine. This dialog edits the values; the machine's key stays taken. */
  inputs: WorkflowInputDeclaration[]
  configured: string[]
  changes: Record<string, string | null>
  onInputs: WorkflowInputEdit
  /** Changes the type of machine. Left out where nothing can change it. */
  changeType?: Omit<ChangeTypeProps, 'current' | 'returnFocus' | 'onClose'>
}

const InputsContext = createContext<InputsState | null>(null)

export function WorkflowInputsProvider({
  children,
  groupEditorChanges,
  ...state
}: InputsState & { children: ReactNode; groupEditorChanges: (edit: () => void) => void }) {
  const { inputs } = state
  const values = useMemo(() => valueInputs(inputs), [inputs])
  return (
    <InputsContext.Provider value={state}>
      <WorkflowMachineTypeContext.Provider value={machineInputs(inputs)[0]?.type ?? null}>
        <WorkflowInputDeclarationsContext.Provider value={values}>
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
      </WorkflowMachineTypeContext.Provider>
    </InputsContext.Provider>
  )
}

export function WorkflowInputSettings({ steps }: { steps: AutomationStepForm[] }) {
  const t = useTranslations('automationEditor.inputs')
  const typeName = useTranslations('sharedUi.machineType')
  const state = useContext(InputsContext)
  const loading = useContext(FormLoadingContext)
  const [editing, setEditing] = useState<{ input?: WorkflowValueInput; stepId?: string } | null>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  const opener = useRef<HTMLButtonElement>(null)
  const [changingType, setChangingType] = useState(false)

  function edit(input: WorkflowValueInput, button: HTMLButtonElement) {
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

  // The button that opened a dialog can be gone after the change it made.
  const returnFocus = () => (opener.current?.isConnected ? opener.current : addButton.current)

  if (!state && !loading) return null
  const values = valueInputs(state?.inputs)
  const machine = machineInputs(state?.inputs).at(0)
  const changeType = state?.changeType
  const canChangeType = Boolean(changeType?.types.some(type => type !== machine?.type))
  return (
    <Section
      surface='plain'
      title={t('title')}
      headingSpacing='compact'
      titleClassName='items-center'
      className='mb-8'
      actions={
        <Button
          ref={addButton}
          type='button'
          size='sm'
          variant='secondary'
          disabled={!state || values.length >= maxWorkflowInputs}
          onClick={() => {
            opener.current = addButton.current
            setEditing({})
          }}
        >
          <IconPlus aria-hidden />
          {t('add')}
        </Button>
      }
    >
      <ul className='flex min-w-0 flex-wrap gap-1.5 empty:hidden'>
        {machine ? (
          <li className='min-w-0'>
            <WorkflowMachineChip
              label={t('machineChip', { type: typeName('name', { type: machineTypeWord(machine.type) }) })}
              title={t('machineChipTitle', { key: machine.key })}
              onClick={
                canChangeType
                  ? event => {
                      opener.current = event.currentTarget
                      setChangingType(true)
                    }
                  : undefined
              }
            />
          </li>
        ) : null}
        {values.map(input => (
          <li
            key={input.key}
            className='min-w-0'
          >
            <WorkflowVariableChip
              name={input.key}
              secret={input.type === 'secret'}
              required={input.required}
              aria-label={t('editLabel', { key: input.key })}
              title={t('chipTitle', { type: input.type, required: String(Boolean(input.required)) })}
              onClick={event => edit(input, event.currentTarget)}
            />
          </li>
        ))}
      </ul>
      {!values.length ? (
        <div className={machine ? 'relative mt-2' : 'relative'}>
          <p className={loading ? 'invisible text-sm' : 'text-sm text-foreground-muted'}>{t('empty')}</p>
          {loading && <Skeleton className='absolute inset-y-0 w-3/4' />}
        </div>
      ) : null}
      {changingType && machine && changeType ? (
        <ChangeTypeDialog
          {...changeType}
          current={machine.type}
          returnFocus={returnFocus}
          onClose={() => setChangingType(false)}
        />
      ) : null}
      {editing && state && (
        <InputDialog
          {...state}
          original={editing.input}
          stepId={editing.stepId}
          allowSecret
          returnFocus={returnFocus}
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
  original?: WorkflowValueInput
  stepId?: string
  allowSecret: boolean
  onClose: () => void
  onCreated?: (key: string) => void
  groupEditorChanges?: (edit: () => void) => void
  returnFocus: () => HTMLElement | null
}) {
  const t = useTranslations('automationEditor.inputs')
  const [draft, setDraft] = useState<WorkflowValueInput>(original ?? { key: '', type: 'text' })
  const [secretChange, setSecretChange] = useState(original ? changes[original.key] : undefined)
  const [submitted, setSubmitted] = useState(false)
  const [open, setOpen] = useState(true)
  const keyField = useRef<HTMLInputElement>(null)
  const values = valueInputs(inputs)
  const saved = Boolean(original && configured.includes(original.key))
  const locked = Boolean(stepId || saved)
  const key = draft.key.trim()
  let keyError: string | undefined
  if (!workflowInputKeyPattern.test(key)) {
    keyError = t('keyPattern')
  } else if (Object.hasOwn(Object.prototype, key)) {
    keyError = t('keyReserved')
  } else if (!original && values.length >= maxWorkflowInputs) {
    keyError = t('keyLimit', { count: maxWorkflowInputs })
  } else if (inputs.some(input => input.key === key && input.key !== original?.key)) {
    keyError = t('keyTaken')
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
    const declarations = original ? values.map(item => (item.key === original.key ? input : item)) : [...values, input]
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
    onInputs(values.filter(input => input.key !== original.key))
    close()
  }
  const keyHint =
    [saved && t('keyHintSaved'), stepId && t('keyHintUsed', { step: stepId })].filter(Boolean).join(' ') || t('keyHint')
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={setOpen}
      onOpenChangeComplete={visible => {
        if (!visible) onClose()
      }}
    >
      <ResponsiveDialogContent
        data-editor-dialog=''
        data-workflow-inputs=''
        initialFocus={keyField}
        finalFocus={returnFocus}
        showCloseButton={false}
      >
        <ResponsiveDialogBody>
          <DialogHeader>
            <ResponsiveDialogTitle>{original ? t('editTitle') : t('addTitle')}</ResponsiveDialogTitle>
            <ResponsiveDialogDescription>{t('dialogDescription')}</ResponsiveDialogDescription>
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
              label={t('keyLabel')}
              layout='vertical'
              hint={keyHint}
              error={submitted ? keyError : undefined}
            >
              <Input
                ref={keyField}
                readOnly={locked}
                value={draft.key}
                required
                placeholder={t('keyPlaceholder')}
                maxLength={64}
                autoComplete='off'
                spellCheck={false}
                onChange={event => setDraft({ ...draft, key: event.target.value })}
              />
            </FormField>
            <FormField
              label={t('typeLabel')}
              hint={!allowSecret ? t('textOnly') : undefined}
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
                  aria-label={t('typeLabel')}
                  className='w-full'
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value='text'>{t('typeText')}</SelectItem>
                  <SelectItem value='secret'>{t('typeSecret')}</SelectItem>
                </SelectContent>
              </Select>
            </FormField>
            {draft.type === 'text' ? (
              <FormField
                label={t('defaultValue')}
                layout='vertical'
              >
                <Input
                  value={draft.default ?? ''}
                  maxLength={maxWorkflowInputValueLength}
                  onChange={event => setDraft({ ...draft, default: event.target.value || undefined })}
                />
              </FormField>
            ) : (
              <SavedSecretField
                label={key || t('secretFallbackLabel')}
                saved={saved}
                change={secretChange}
                onChange={setSecretChange}
                error={submitted && emptySecret ? t('secretEmpty') : undefined}
              />
            )}
            <FormField
              label={t('required')}
              layout='horizontal'
            >
              <Switch
                checked={Boolean(draft.required)}
                onCheckedChange={required => setDraft({ ...draft, required })}
              />
            </FormField>
            <DialogActions
              leading={
                original && (
                  <Button
                    type='button'
                    variant='danger-ghost'
                    className='me-auto'
                    disabled={Boolean(stepId)}
                    onClick={remove}
                  >
                    {t('remove')}
                  </Button>
                )
              }
              cancelVariant='ghost'
              onCancel={close}
              submitLabel={original ? t('apply') : t('add')}
            />
          </form>
        </ResponsiveDialogBody>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}
