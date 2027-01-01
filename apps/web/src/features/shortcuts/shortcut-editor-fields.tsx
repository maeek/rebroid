'use client'

import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { Hint } from '@/components/ui/hint'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { ResourceInputField } from '@/shared/ui/automation/resource-input-field'
import type { ProfileBinding } from './shortcut-draft'
import type { ShortcutEditorController } from './use-shortcut-editor'

function secretHintKey(configured: boolean, required: boolean) {
  if (configured) return 'secretConfigured'
  if (required) return 'secretRequired'
  return 'secretOptional'
}

/** Saved text inputs and the launch review switch of the selected workflow. */
export function ShortcutInputsFieldset({ editor }: { editor: ShortcutEditorController }) {
  const t = useTranslations('shortcuts.inputs')
  const { draft, dispatch, selectedWorkflow, currentSettings, textValues, missing, busy } = editor
  const { inputs = [], resourceInputs = [] } = selectedWorkflow ?? {}
  if (!selectedWorkflow || inputs.length + resourceInputs.length === 0) return null
  const defaultHint = (value?: string) => {
    if (value === undefined) return t('noDefault')
    return value ? t('default', { value }) : t('emptyDefault')
  }
  const revision = selectedWorkflow.inputRevision ?? 0
  const change = (next: Record<string, string>) =>
    dispatch({
      type: 'edit',
      fields: { settings: { revision, textValues: next, askBeforeRun: currentSettings?.askBeforeRun ?? false } }
    })
  return (
    <fieldset
      className='grid gap-3'
      disabled={busy}
    >
      <legend className='mb-2 text-sm font-medium'>{t('legend')}</legend>
      <p className='text-sm text-foreground-muted'>{t('description')}</p>
      {draft.settings && !currentSettings ? (
        <Hint
          live
          tone='warning'
        >
          {t('changed')}
        </Hint>
      ) : null}
      {resourceInputs.map(input => (
        // One that is left open is asked for at each run.
        <ResourceInputField
          key={input.key}
          input={{ ...input, required: false }}
          value={textValues[input.key]}
          disabled={busy}
          onChange={value => change({ ...textValues, [input.key]: value })}
        />
      ))}
      {inputs.map(input =>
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
              placeholder={input.default === undefined ? t('enterText') : t('useDefault')}
              onChange={event => {
                const next = { ...textValues }
                if (event.target.value) next[input.key] = event.target.value
                else delete next[input.key]
                change(next)
              }}
            />
          </FormField>
        ) : (
          <p
            key={input.key}
            className='text-sm'
          >
            {t('secretLine', {
              key: input.key,
              hint: t(secretHintKey(!!selectedWorkflow.configuredSecrets?.includes(input.key), !!input.required))
            })}
          </p>
        )
      )}
      <FormField
        layout='horizontal'
        label={t('review')}
        description={
          missing.length
            ? t('reviewMissing', { keys: missing.map(input => input.key).join(', ') })
            : t('reviewDescription')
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
  const t = useTranslations('shortcuts.profile')
  const { draft, dispatch, busy } = editor
  return (
    <>
      {canPinProfile || draft.binding !== 'current' ? (
        <>
          <FormField
            layout='vertical'
            label={t('label')}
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
                <SelectItem value='current'>{t('current')}</SelectItem>
                <SelectItem
                  value='persistent'
                  disabled={!canPinProfile}
                >
                  {t('persistent')}
                </SelectItem>
                <SelectItem
                  value='temporary'
                  disabled={!canPinProfile}
                >
                  {t('temporary')}
                </SelectItem>
              </SelectContent>
            </Select>
          </FormField>
          {draft.binding === 'persistent' ? (
            <FormField
              layout='vertical'
              label={t('name')}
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
          label={t('start')}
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
