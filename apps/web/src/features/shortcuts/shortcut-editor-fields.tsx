'use client'

import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import type { ProfileBinding } from './shortcut-draft'
import type { ShortcutEditorController } from './use-shortcut-editor'

function secretHint(configured: boolean, required: boolean) {
  if (configured) return 'Uses the workflow’s saved secret unless you enter a value at launch.'
  if (required) return 'Enter this secret at launch.'
  return 'Optional secret. Enable input review to supply it at launch.'
}

function defaultHint(value?: string) {
  if (value === undefined) return 'No workflow default.'
  return value ? 'The workflow default is “' + value + '”.' : 'The workflow default is empty.'
}

/** Saved text inputs and the launch review switch of the selected workflow. */
export function ShortcutInputsFieldset({ editor }: { editor: ShortcutEditorController }) {
  const { draft, dispatch, selectedWorkflow, currentSettings, textValues, missing, busy } = editor
  if (!selectedWorkflow?.inputs?.length) return null
  const revision = selectedWorkflow.inputRevision ?? 0
  return (
    <fieldset
      className='grid gap-3'
      disabled={busy}
    >
      <legend className='mb-2 text-sm font-medium'>Shortcut inputs</legend>
      <p className='text-sm text-foreground-muted'>
        Saved text is reused on every run. Leave a field empty to use its workflow default. Secrets can be entered for
        one run or taken from the workflow.
      </p>
      {draft.settings && !currentSettings ? (
        <Notice tone='warning'>Workflow inputs changed. Review these fields before saving.</Notice>
      ) : null}
      {selectedWorkflow.inputs.map(input =>
        input.type === 'text' ? (
          <FormField
            key={input.key}
            label={input.key}
            layout='vertical'
            hint={defaultHint(input.default)}
          >
            <Input
              value={textValues[input.key] ?? ''}
              maxLength={4096}
              placeholder={input.default === undefined ? 'Enter reusable text' : 'Use workflow default'}
              onChange={event => {
                const next = { ...textValues }
                if (event.target.value) next[input.key] = event.target.value
                else delete next[input.key]
                dispatch({
                  type: 'edit',
                  fields: {
                    settings: { revision, textValues: next, askBeforeRun: currentSettings?.askBeforeRun ?? false }
                  }
                })
              }}
            />
          </FormField>
        ) : (
          <p
            key={input.key}
            className='text-sm'
          >
            {input.key} · {secretHint(!!selectedWorkflow.configuredSecrets?.includes(input.key), !!input.required)}
          </p>
        )
      )}
      <FormField
        layout='horizontal'
        label='Review inputs before each run'
        description={
          missing.length
            ? 'At launch, enter ' + missing.map(input => input.key).join(', ') + '.'
            : 'Review or change values for a single run.'
        }
      >
        <Switch
          checked={!!missing.length || !!currentSettings?.askBeforeRun}
          disabled={busy || !!missing.length}
          onCheckedChange={askBeforeRun =>
            dispatch({ type: 'edit', fields: { settings: { revision, textValues, askBeforeRun } } })
          }
        />
      </FormField>
    </fieldset>
  )
}

/** Profile binding and start policy of a managed app target. */
export function ShortcutManagedTargetFields({
  editor,
  canStart,
  canPinProfile
}: {
  editor: ShortcutEditorController
  canStart: boolean
  canPinProfile: boolean
}) {
  const { draft, dispatch, busy } = editor
  return (
    <>
      {canPinProfile || draft.binding !== 'current' ? (
        <>
          <FormField
            layout='vertical'
            label='App profile'
            controlId='shortcut-profile'
          >
            <Select
              value={draft.binding}
              onValueChange={(binding: ProfileBinding) => dispatch({ type: 'edit', fields: { binding } })}
              disabled={busy}
            >
              <SelectTrigger
                id='shortcut-profile'
                className='w-full'
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value='current'>Current app profile</SelectItem>
                <SelectItem
                  value='persistent'
                  disabled={!canPinProfile}
                >
                  Named profile
                </SelectItem>
                <SelectItem
                  value='temporary'
                  disabled={!canPinProfile}
                >
                  Temporary profile
                </SelectItem>
              </SelectContent>
            </Select>
          </FormField>
          {draft.binding === 'persistent' ? (
            <FormField
              layout='vertical'
              label='Profile name'
              required
            >
              <Input
                value={draft.profileName}
                onChange={event => dispatch({ type: 'edit', fields: { profileName: event.target.value } })}
                required
                maxLength={64}
                disabled={busy}
              />
            </FormField>
          ) : null}
        </>
      ) : null}
      {canStart || draft.start ? (
        <FormField
          layout='horizontal'
          label='Start app if stopped'
        >
          <Switch
            checked={draft.start}
            onCheckedChange={start => dispatch({ type: 'edit', fields: { start } })}
            disabled={busy || (!canStart && !draft.start)}
          />
        </FormField>
      ) : null}
    </>
  )
}
