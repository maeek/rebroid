'use client'

import { useState } from 'react'
import { alertDestinationTypes } from '@rebroid/core/contracts/alert-values'
import { displayNameLength } from '@rebroid/core/text/input-limits'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { DialogForm, FormDialog } from '@/components/ui/form-dialog'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { useAction } from '@/hooks/use-action'
import { saveAlertDestinationAction } from '@/server/orchestrator/alerts/actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { emptyTarget, invalidTargetFields, targetFields, targetOf, type TargetFieldName } from './destination-fields'
import { useDestinationTypeName } from './destination-text'
import type { AlertDestination, AlertDestinationType } from '@/shared/contracts/alerts'

const TargetFields = ({
  type,
  values,
  invalid,
  onChange
}: {
  type: AlertDestinationType
  values: typeof emptyTarget
  invalid: ReadonlySet<TargetFieldName>
  onChange: (name: TargetFieldName, value: string) => void
}) => {
  const t = useTranslations('alerts.destinations.dialog')
  return targetFields[type].map(({ name, maxLength, secret, optional, placeholder }) => (
    <FormField
      key={`${type}-${name}`}
      layout='vertical'
      required={!optional}
      label={optional ? t('optional', { field: t(`fields.${name}`) }) : t(`fields.${name}`)}
      error={invalid.has(name) ? t(`invalid.${name}`) : undefined}
    >
      <Input
        type={secret ? 'password' : 'text'}
        value={values[name]}
        maxLength={maxLength}
        required={!optional}
        placeholder={placeholder}
        autoCapitalize='none'
        autoComplete={secret ? 'new-password' : 'off'}
        spellCheck={false}
        onChange={event => onChange(name, event.target.value)}
      />
    </FormField>
  ))
}

const DestinationForm = ({
  destination,
  onSaved
}: {
  destination: AlertDestination | null
  onSaved: (destination: AlertDestination) => void
}) => {
  const t = useTranslations('alerts.destinations.dialog')
  const typeName = useDestinationTypeName()
  const [name, setName] = useState(destination?.name ?? '')
  const [type, setType] = useState<AlertDestinationType>(destination?.type ?? 'ntfy')
  const [values, setValues] = useState(emptyTarget)
  const [openToAll, setOpenToAll] = useState(destination?.openToAll ?? false)
  // The saved address is a secret that never comes back, so a change to it starts empty.
  const [entering, setEntering] = useState(destination === null)
  const [checked, setChecked] = useState(false)
  const { run, pending, failure, clearFailure } = useAction()
  const invalid = new Set(entering ? invalidTargetFields(type, values).map(field => field.name) : [])
  const unnamed = name.trim().length < displayNameLength.min

  const save = async () => {
    setChecked(true)
    if (unnamed || invalid.size > 0) return
    await run(async () =>
      onSaved(
        unwrapActionResult(
          await saveAlertDestinationAction({
            id: destination?.id ?? null,
            name: name.trim(),
            enabled: destination?.enabled ?? true,
            openToAll,
            ...(entering && { target: targetOf(type, values) })
          })
        )
      )
    )
  }

  return (
    <DialogForm
      submitLabel={destination ? t('save') : t('add')}
      pendingLabel={t('saving')}
      pending={pending}
      failure={failure}
      onSubmit={() => void save()}
    >
      <FormField
        layout='vertical'
        required
        label={t('name')}
        error={checked && unnamed ? t('nameMissing', { count: displayNameLength.min }) : undefined}
      >
        <Input
          value={name}
          maxLength={displayNameLength.max}
          required
          autoComplete='off'
          placeholder={t('namePlaceholder')}
          onChange={event => setName(event.target.value)}
        />
      </FormField>
      {entering ? (
        <>
          <FormField
            layout='vertical'
            label={t('type')}
            description={t(`help.${type}`)}
          >
            <Select
              value={type}
              onValueChange={(next: AlertDestinationType) => {
                setType(next)
                setChecked(false)
                clearFailure()
              }}
            >
              <SelectTrigger className='w-full'>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {alertDestinationTypes.map(option => (
                  <SelectItem
                    key={option}
                    value={option}
                  >
                    {typeName(option)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
          <TargetFields
            type={type}
            values={values}
            invalid={checked ? invalid : new Set()}
            onChange={(field, value) => {
              setValues(current => ({ ...current, [field]: value }))
              clearFailure()
            }}
          />
        </>
      ) : (
        <div className='flex flex-wrap items-center justify-between gap-x-4 gap-y-2'>
          <p className='min-w-0 text-sm wrap-anywhere text-foreground-muted'>
            {t('saved', { type: typeName(type), server: destination?.server ?? '' })}
          </p>
          <Button
            type='button'
            variant='outline'
            size='sm'
            onClick={() => setEntering(true)}
          >
            {t('replace')}
          </Button>
        </div>
      )}
      <FormField
        layout='horizontal'
        label={t('openToAll')}
        description={t('openToAllHelp')}
      >
        <Switch
          checked={openToAll}
          onCheckedChange={setOpenToAll}
        />
      </FormField>
    </DialogForm>
  )
}

/** Adds a destination, or changes its name and, when asked, its address. */
export const DestinationDialog = ({
  destination,
  open,
  onOpenChange,
  onSaved
}: {
  /** The one to change, or null for a new one. */
  destination: AlertDestination | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onSaved: (destination: AlertDestination) => void
}) => {
  const t = useTranslations('alerts.destinations.dialog')
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={destination ? t('editTitle', { name: destination.name }) : t('addTitle')}
    >
      <DestinationForm
        destination={destination}
        onSaved={onSaved}
      />
    </FormDialog>
  )
}
