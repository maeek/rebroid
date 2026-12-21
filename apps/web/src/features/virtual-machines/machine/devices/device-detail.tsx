'use client'

import { useState, type ReactNode } from 'react'
import { IconArrowBackUp, IconChevronLeft, IconTrash } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { Notice } from '@/components/ui/notice'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { cn } from '@/lib/utils'
import { SettingsSections } from '@/shared/ui/settings/settings-layout'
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
import { usesFields } from './device-catalog'
import { DeviceFieldsForm } from './device-fields'
import { HostDevicePicker } from './host-device-picker'
import { newDeviceXml } from './new-device-xml'
import { XmlDeviceFields } from './xml-device-fields'
import type { VirtualMachineDefinitionDevice } from '@/shared/contracts/virtual-machines'

type DetailView = 'settings' | 'xml'

/** The title row of the detail pane, with the phone's way back to the list. */
const DetailHeader = ({
  title,
  onBack,
  children
}: {
  title: string
  onBack?: () => void
  children?: React.ReactNode
}) => {
  const t = useTranslations('virtualMachines.machine.devices')
  return (
    <div className='flex flex-wrap items-center gap-2'>
      {onBack ? (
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
      ) : null}
      <h2 className='min-w-0 flex-1 truncate text-xl font-medium'>{title}</h2>
      {children}
    </div>
  )
}

/** The messages of error codes as one line. Takes a plain function: comparing translator types is costly. */
const codesText = (codes: readonly string[], message: (code: string) => string) => codes.map(message).join(' ')

/** The device's pending errors that are not about one field: its XML, or the whole device. */
const DeviceErrorNotice = ({ codes }: { codes: readonly string[] | undefined }) => {
  const t = useTranslations('virtualMachines.machine.devices')
  if (!codes || codes.length === 0) return null
  return (
    <Notice
      tone='danger'
      title={codesText(codes, code => t(`errors.${code}` as never))}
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
  hideTitle = false,
  onChange
}: {
  saved: Resources
  resources: Resources
  /** Error codes by `vcpus` and `memoryMiB`. */
  errors: Record<string, string[]>
  disabled: boolean
  onBack?: () => void
  /** Leaves the title to the panel around it. */
  hideTitle?: boolean
  onChange: (key: keyof Resources, value: number) => void
}) => {
  const t = useTranslations('virtualMachines.machine.devices')
  const fields = [
    { key: 'vcpus', hint: t('resources.vcpusHint') },
    { key: 'memoryMiB', hint: t('resources.memoryMiBHint') }
  ] as const
  return (
    <div className='grid min-w-0 content-start gap-5'>
      {hideTitle ? null : (
        <DetailHeader
          title={t('resources.title')}
          onBack={onBack}
        />
      )}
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
              error={codes ? codesText(codes, code => t(`errors.${code}` as never)) : undefined}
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
  hostId,
  uuid,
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
  allowXml,
  supportedOptions,
  onXml,
  onPreviewXml,
  onRevert,
  onRemove,
  onRestore,
  extras
}: {
  hostId: string
  uuid: string
  device: VirtualMachineDefinitionDevice | AddedDevice
  kind: DeviceKind
  title: string
  draft: Draft
  fields: Record<string, FieldValue>
  /** Error codes by field name; `''` holds those of the whole device. */
  errors: Record<string, string[]>
  removed: boolean
  disabled: boolean
  onBack?: () => void
  onField: (key: string, value: FieldValue) => void
  allowXml: boolean
  supportedOptions?: Record<string, string[]>
  onXml: (xml: string) => void
  onPreviewXml?: () => Promise<string | null>
  onRevert: () => void
  onRemove: () => void
  onRestore: () => void
  /** Sections after a saved device's settings that are not part of its definition, such as its disk's storage. */
  extras?: ReactNode
}) => {
  const t = useTranslations('virtualMachines.machine.devices')
  const [view, setView] = useState<DetailView>('settings')
  const [previewFragment, setPreviewFragment] = useState<string | null>(null)
  const saved = 'summary' in device ? device : null
  const original = 'summary' in device ? device.xml : device.template
  const generated = view === 'xml' && !original && usesFields(kind) ? newDeviceXml(kind, fields) : ''
  const fragment = draft.xml[device.id] ?? (view === 'xml' ? previewFragment : null) ?? original ?? generated
  const xmlManaged = isXmlManaged(draft, device.id)
  const pendingEdits =
    (!saved && usesFields(kind) && !xmlManaged) || Object.keys(draft.edits[device.id] ?? {}).length > 0
  const modified = xmlManaged || pendingEdits
  const switchView = async (next: DetailView) => {
    if (disabled || next === view) return
    if (next === 'xml' && saved && pendingEdits && !xmlManaged && onPreviewXml) {
      const xml = await onPreviewXml()
      if (xml === null) return
      setPreviewFragment(xml)
    } else {
      setPreviewFragment(null)
    }
    setView(next)
  }

  if (removed) {
    return (
      <div className='grid min-w-0 content-start gap-5'>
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
              variant='secondary'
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
    <div
      className={cn(
        'grid min-w-0 content-start gap-5',
        view === 'xml' && '@min-[640px]:lg:flex @min-[640px]:lg:flex-1 @min-[640px]:lg:min-h-0 @min-[640px]:lg:flex-col'
      )}
    >
      <DetailHeader
        title={title}
        onBack={onBack}
      >
        {allowXml ? (
          <SegmentedControl
            size='sm'
            aria-label={t('detail.tabs')}
            value={view}
            onValueChange={next => void switchView(next)}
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
            onClick={() => {
              setPreviewFragment(null)
              onRevert()
            }}
          >
            <IconArrowBackUp className='size-4' />
            {t('detail.revert')}
          </Button>
        ) : null}
        <Button
          type='button'
          variant='danger'
          size='sm'
          disabled={disabled}
          onClick={onRemove}
        >
          <IconTrash className='size-4' />
          {t('detail.remove')}
        </Button>
      </DetailHeader>
      <DeviceErrorNotice codes={errors[''] ?? errors.xml} />
      {view === 'settings' && !usesFields(kind) ? (
        <SettingsSections>
          {allowXml && kind === 'hostdev' ? (
            <HostDevicePicker
              hostId={hostId}
              uuid={uuid}
              xml={fragment}
              disabled={disabled}
              onChange={onXml}
            />
          ) : null}
          <XmlDeviceFields
            supportedOptions={supportedOptions}
            xml={fragment}
            disabled={disabled}
            onChange={onXml}
          />
        </SettingsSections>
      ) : null}
      {view === 'settings' && usesFields(kind) ? (
        <>
          {xmlManaged ? (
            <Notice
              tone='info'
              title={t('detail.xmlManaged')}
            />
          ) : null}
          <DeviceFieldsForm
            supportedOptions={supportedOptions}
            hostId={allowXml ? hostId : undefined}
            kind={kind}
            fields={fields}
            saved={saved?.fields}
            added={!saved}
            disabled={disabled}
            errors={errors}
            limitsEditable={allowXml}
            onChange={onField}
          />
        </>
      ) : null}
      {view === 'settings' && extras ? <SettingsSections>{extras}</SettingsSections> : null}
      {view === 'xml' ? (
        <div className='flex min-w-0 flex-col gap-3 @min-[640px]:lg:flex-1 @min-[640px]:lg:min-h-0'>
          <div className='grid gap-1'>
            <h3 className='text-sm font-medium'>{t('detail.xmlLabel')}</h3>
            <p className='text-xs text-foreground-muted'>{t('detail.xmlHint')}</p>
          </div>
          {pendingEdits && !previewFragment && saved ? (
            <Notice
              tone='warning'
              title={t('detail.xmlReplacesFields')}
            />
          ) : null}
          <XmlEditor
            value={fragment}
            label={t('detail.xmlLabel')}
            onChange={disabled ? undefined : onXml}
            className='@min-[640px]:lg:h-auto @min-[640px]:lg:flex-1 @min-[640px]:lg:min-h-0'
          />
        </div>
      ) : null}
    </div>
  )
}
