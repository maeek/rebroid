'use client'

import { useState } from 'react'
import { IconArrowBackUp, IconChevronLeft, IconTrash } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { XmlEditor } from '@/shared/ui/xml-editor'
import {
  isXmlManaged,
  resourceLimits,
  type AddedDevice,
  type DeviceKind,
  type Draft,
  type FieldValue,
  type Resources
} from './definition-draft'
import { DeviceFieldsForm } from './device-fields'
import type { VirtualMachineDefinitionDevice } from '@/shared/contracts/virtual-machines'

type DetailView = 'settings' | 'xml'

/** The title row of the detail pane, with the phone's way back to the list. */
const DetailHeader = ({
  title,
  onBack,
  children
}: {
  title: string
  onBack: () => void
  children?: React.ReactNode
}) => {
  const t = useTranslations('virtualMachines.machine.devices')
  return (
    <div className='flex flex-wrap items-center gap-2'>
      <Button
        type='button'
        variant='ghost'
        size='sm'
        onClick={onBack}
        className='-ms-2 lg:hidden'
      >
        <IconChevronLeft className='size-4' />
        {t('list.back')}
      </Button>
      <h3 className='min-w-0 flex-1 truncate text-base font-medium'>{title}</h3>
      {children}
    </div>
  )
}

const codesText = (t: ReturnType<typeof useTranslations>, codes: readonly string[]) =>
  codes.map(code => t(`errors.${code}` as never)).join(' ')

/** The device's pending errors that are not about one field: its XML, or the whole device. */
const DeviceErrorNotice = ({ codes }: { codes: readonly string[] | undefined }) => {
  const t = useTranslations('virtualMachines.machine.devices')
  if (!codes || codes.length === 0) return null
  return (
    <Notice
      tone='danger'
      title={codesText(t, codes)}
    />
  )
}

/** CPU and memory. */
export const ResourcesDetail = ({
  saved,
  resources,
  errors,
  disabled,
  onBack,
  onChange
}: {
  saved: Resources
  resources: Resources
  /** Error codes by `vcpus` and `memoryMiB`. */
  errors: Record<string, string[]>
  disabled: boolean
  onBack: () => void
  onChange: (key: keyof Resources, value: number) => void
}) => {
  const t = useTranslations('virtualMachines.machine.devices')
  const fields = [
    { key: 'vcpus', hint: t('resources.vcpusHint') },
    { key: 'memoryMiB', hint: t('resources.memoryMiBHint') }
  ] as const
  return (
    <div className='grid content-start gap-4'>
      <DetailHeader
        title={t('resources.title')}
        onBack={onBack}
      />
      <div className='grid gap-4 sm:grid-cols-2'>
        {fields.map(({ key, hint }) => {
          const codes = errors[key]
          return (
            <FormField
              key={key}
              layout='vertical'
              label={t(`resources.${key}`)}
              hint={hint}
              modified={saved[key] !== resources[key]}
              error={codes ? codesText(t, codes) : undefined}
            >
              <Input
                name={key}
                type='number'
                inputMode='numeric'
                min={resourceLimits[key].min}
                max={resourceLimits[key].max}
                disabled={disabled}
                value={resources[key] === null || Number.isNaN(resources[key]) ? '' : resources[key]}
                onChange={event =>
                  onChange(key, event.target.value.trim() === '' ? Number.NaN : Number(event.target.value))
                }
              />
            </FormField>
          )
        })}
      </div>
    </div>
  )
}

/** One device: its settings or its XML, with revert and remove. A removed device shows only its way back. */
export const DeviceDetail = ({
  device,
  kind,
  title,
  draft,
  fields,
  errors,
  removed,
  disabled,
  onBack,
  onField,
  onXml,
  onRevert,
  onRemove,
  onRestore
}: {
  device: VirtualMachineDefinitionDevice | AddedDevice
  kind: DeviceKind
  title: string
  draft: Draft
  fields: Record<string, FieldValue>
  /** Error codes by field name; `''` holds those of the whole device. */
  errors: Record<string, string[]>
  removed: boolean
  disabled: boolean
  onBack: () => void
  onField: (key: string, value: FieldValue) => void
  onXml: (xml: string) => void
  onRevert: () => void
  onRemove: () => void
  onRestore: () => void
}) => {
  const t = useTranslations('virtualMachines.machine.devices')
  const [view, setView] = useState<DetailView>('settings')
  const saved = 'summary' in device ? device : null
  const xmlManaged = isXmlManaged(draft, device.id)
  const pendingEdits = Object.keys(draft.edits[device.id] ?? {}).length > 0
  const modified = xmlManaged || pendingEdits

  if (removed) {
    return (
      <div className='grid content-start gap-4'>
        <DetailHeader
          title={title}
          onBack={onBack}
        />
        <Notice
          tone='warning'
          title={t('detail.removedTitle')}
          description={t('detail.removedDescription')}
          actions={
            <Button
              type='button'
              variant='outline'
              size='sm'
              disabled={disabled}
              onClick={onRestore}
            >
              <IconArrowBackUp className='size-4' />
              {t('list.undo')}
            </Button>
          }
        />
      </div>
    )
  }

  return (
    <div className='grid content-start gap-4'>
      <DetailHeader
        title={title}
        onBack={onBack}
      >
        {saved ? (
          <SegmentedControl
            size='sm'
            aria-label={t('detail.tabs')}
            value={view}
            onValueChange={setView}
            options={[
              { value: 'settings', label: t('detail.settings') },
              { value: 'xml', label: t('detail.xml') }
            ]}
          />
        ) : null}
        {modified && saved ? (
          <Button
            type='button'
            variant='ghost'
            size='sm'
            disabled={disabled}
            onClick={onRevert}
          >
            <IconArrowBackUp className='size-4' />
            {t('detail.revert')}
          </Button>
        ) : null}
        <Button
          type='button'
          variant='ghost'
          size='sm'
          disabled={disabled}
          onClick={onRemove}
        >
          <IconTrash className='size-4' />
          {t('detail.remove')}
        </Button>
      </DetailHeader>
      <DeviceErrorNotice codes={errors['']} />
      {view === 'settings' || !saved ? (
        <>
          {xmlManaged ? (
            <Notice
              tone='info'
              title={t('detail.xmlManaged')}
            />
          ) : null}
          <DeviceFieldsForm
            kind={kind}
            fields={fields}
            saved={saved?.fields}
            added={!saved}
            disabled={disabled}
            errors={errors}
            onChange={onField}
          />
        </>
      ) : (
        <div className='grid gap-3'>
          {pendingEdits ? (
            <Notice
              tone='warning'
              title={t('detail.xmlReplacesFields')}
            />
          ) : null}
          <XmlEditor
            value={draft.xml[device.id] ?? saved.xml}
            label={t('detail.xmlLabel')}
            onChange={disabled ? undefined : onXml}
          />
          <p className='text-xs text-foreground-muted'>{t('detail.xmlHint')}</p>
        </div>
      )}
    </div>
  )
}
