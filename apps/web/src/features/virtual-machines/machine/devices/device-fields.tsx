'use client'

import { useId } from 'react'
import { useTranslations } from 'next-intl'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { definitionErrorKey } from '@/shared/model/virtual-machines/machine-definition-errors'
import type { DeviceFields, DeviceKind, FieldValue } from './definition-draft'

type FieldSpec = {
  key: string
  control: 'text' | 'select' | 'number' | 'switch'
  options?: readonly string[]
  visible?: (fields: DeviceFields) => boolean
  /** Set when the device is added and fixed afterwards. */
  identity?: boolean
  /** Leaving it empty is allowed: the server picks the value. */
  automatic?: 'mac' | 'port'
}

const optionNames = ['device', 'bus', 'format', 'sourceType', 'model', 'type', 'listen'] as const
type OptionName = (typeof optionNames)[number]

const specs: Record<DeviceKind, readonly FieldSpec[]> = {
  disk: [
    { key: 'device', control: 'select', options: ['disk', 'cdrom'] },
    { key: 'target', control: 'text', identity: true },
    { key: 'bus', control: 'select', options: ['virtio', 'sata', 'scsi', 'ide', 'usb'] },
    { key: 'format', control: 'select', options: ['qcow2', 'raw'], visible: fields => fields.device !== 'cdrom' },
    { key: 'sourceType', control: 'select', options: ['file', 'volume', 'none'] },
    { key: 'file', control: 'text', visible: fields => fields.sourceType === 'file' },
    { key: 'pool', control: 'text', visible: fields => fields.sourceType === 'volume' },
    { key: 'volume', control: 'text', visible: fields => fields.sourceType === 'volume' },
    { key: 'readOnly', control: 'switch' }
  ],
  interface: [
    { key: 'mac', control: 'text', identity: true, automatic: 'mac' },
    { key: 'sourceType', control: 'select', options: ['network', 'bridge'] },
    { key: 'network', control: 'text', visible: fields => fields.sourceType === 'network' },
    { key: 'bridge', control: 'text', visible: fields => fields.sourceType === 'bridge' },
    { key: 'model', control: 'select', options: ['virtio', 'e1000e', 'e1000', 'rtl8139'] }
  ],
  graphics: [
    { key: 'type', control: 'select', options: ['vnc', 'spice'] },
    { key: 'listen', control: 'select', options: ['address', 'socket', 'none'] },
    { key: 'address', control: 'text', visible: fields => fields.listen === 'address' },
    { key: 'port', control: 'number', automatic: 'port' }
  ]
}

const isOptionName = (key: string): key is OptionName => (optionNames as readonly string[]).includes(key)

const asText = (value: FieldValue | undefined) => (value === null || value === undefined ? '' : String(value))

/** The typed fields of one device: a control per field, with the refusals that name it. */
export const DeviceFieldsForm = ({
  kind,
  fields,
  saved,
  added,
  disabled,
  errors,
  onChange
}: {
  kind: DeviceKind
  fields: DeviceFields
  /** The saved fields of a saved device, to mark what changed. Absent for an added device. */
  saved?: DeviceFields
  added: boolean
  disabled: boolean
  /** Error codes by field name. */
  errors: Record<string, string[]>
  onChange: (key: string, value: FieldValue) => void
}) => {
  const t = useTranslations('virtualMachines.machine.devices')
  const idBase = useId()
  const label = (key: string) => t(`fields.${kind}.${key}` as never)
  const optionLabel = (name: OptionName, value: string) => t(`options.${name}.${value}` as never)
  const errorText = (key: string) => {
    const codes = errors[key]
    return codes ? codes.map(code => t(`errors.${code}` as never)).join(' ') : undefined
  }

  return (
    <div className='grid gap-4 sm:grid-cols-2'>
      {specs[kind]
        .filter(spec => spec.visible?.(fields) ?? true)
        .map(spec => {
          const value = fields[spec.key]
          const locked = spec.identity === true && !added
          const modified = saved ? !Object.is(saved[spec.key], value) : undefined
          const common = {
            controlId: `${idBase}-${spec.key}`,
            label: label(spec.key),
            error: errorText(spec.key),
            modified
          }
          if (spec.control === 'switch') {
            return (
              <FormField
                key={spec.key}
                layout='vertical'
                {...common}
              >
                <Switch
                  checked={value === true}
                  disabled={disabled}
                  onCheckedChange={checked => onChange(spec.key, checked)}
                />
              </FormField>
            )
          }
          if (spec.control === 'select' && isOptionName(spec.key)) {
            const name = spec.key
            const current = asText(value)
            // A value the editor can read but not set, such as a block device source, stays visible.
            const options =
              current === '' || spec.options?.includes(current)
                ? (spec.options ?? [])
                : [...(spec.options ?? []), current]
            return (
              <FormField
                key={spec.key}
                layout='vertical'
                {...common}
              >
                <Select
                  value={current === '' ? undefined : current}
                  disabled={disabled}
                  onValueChange={next => onChange(spec.key, next)}
                >
                  <SelectTrigger className='w-full'>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {options.map(option => {
                      const settable = spec.options?.includes(option) ?? false
                      return (
                        <SelectItem
                          key={option}
                          value={option}
                          disabled={!settable}
                        >
                          {optionLabel(name, option)}
                        </SelectItem>
                      )
                    })}
                  </SelectContent>
                </Select>
              </FormField>
            )
          }
          let description: string | undefined
          if (locked) description = t('detail.identityLocked')
          let placeholder: string | undefined
          if (spec.automatic === 'mac' && !locked) placeholder = t('detail.macAuto')
          if (spec.automatic === 'port') placeholder = t('detail.portAuto')
          return (
            <FormField
              key={spec.key}
              layout='vertical'
              {...common}
              description={description}
            >
              <Input
                name={spec.key}
                autoComplete='off'
                spellCheck={false}
                disabled={disabled || locked}
                type={spec.control === 'number' ? 'number' : undefined}
                inputMode={spec.control === 'number' ? 'numeric' : undefined}
                placeholder={placeholder}
                value={asText(value)}
                onChange={event => {
                  const text = event.target.value
                  if (spec.control !== 'number') onChange(spec.key, text)
                  else onChange(spec.key, text.trim() === '' ? null : Number(text))
                }}
              />
            </FormField>
          )
        })}
    </div>
  )
}

/** The refusal codes of one device by field name (`''` for the whole device), from the draft's or the server's keyed errors. */
export const deviceFieldErrors = (errors: Record<string, string[]>, deviceId: string) => {
  const prefix = definitionErrorKey(deviceId, '')
  const byField: Record<string, string[]> = {}
  for (const [key, codes] of Object.entries(errors)) {
    if (key.startsWith(prefix)) byField[key.slice(prefix.length)] = codes
  }
  return byField
}
