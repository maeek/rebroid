'use client'

import { useId } from 'react'
import { useTranslations } from 'next-intl'
import { Input } from '@/components/ui/input'
import { SingleSelectCombobox } from '@/components/ui/single-select-combobox'
import { SettingsBlock, SettingsSections, SettingsSection, SettingsField } from '@/shared/ui/settings/settings-layout'
import { formatDeviceAddress } from '../domain-facts'
import { OptionSegments } from './option-segments'
import { deviceFieldOptions, deviceOptionLabel, kibibyteFields, xmlFieldLabel } from './xml-device-field-options'

// Edits use the same fragment as the XML tab, including unrecognized host options.
export const XmlDeviceFields = ({
  xml,
  supportedOptions,
  disabled,
  onChange
}: {
  xml: string
  supportedOptions?: Record<string, string[]>
  disabled: boolean
  onChange: (xml: string) => void
}) => {
  const t = useTranslations('virtualMachines.machine.devices')
  const id = useId()
  if (typeof DOMParser === 'undefined') return null
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  // The detail pane says above the fields that the XML is not valid.
  if (doc.querySelector('parsererror') || doc.doctype) return null
  const fields: { path: string; value: string; write: (value: string) => void }[] = []
  const visit = (element: Element, path: string) => {
    for (const attr of Array.from(element.attributes)) {
      if (attr.namespaceURI) continue
      fields.push({
        path: path + '.' + attr.name,
        value: attr.value,
        write: value => {
          attr.value = value
        }
      })
    }
    if (
      !element.hasChildNodes() &&
      [
        'rng.backend',
        'memory.target.size',
        'memory.target.node',
        'shmem.size',
        'pstore.size',
        'pstore.path',
        'lease.key',
        'lease.lockspace'
      ].includes(path)
    ) {
      fields.push({
        path,
        value: '',
        write: value => {
          element.textContent = value
        }
      })
    }
    for (const node of Array.from(element.childNodes)) {
      if (node.nodeType === 1) visit(node as Element, path + '.' + node.nodeName)
      if (node.nodeType === 3 && node.nodeValue?.trim())
        fields.push({
          path,
          value: node.nodeValue,
          write: value => {
            node.nodeValue = value
          }
        })
    }
  }
  visit(doc.documentElement, doc.documentElement.tagName)
  const root = doc.documentElement.tagName
  const addressPrefix = root + '.address.'
  const addressFields = fields.filter(field => field.path.startsWith(addressPrefix))
  const addressAttributes = Object.fromEntries(
    addressFields.map(field => [field.path.slice(addressPrefix.length), field.value])
  )
  const address = formatDeviceAddress(addressAttributes)
  const addressSummary =
    address && address !== deviceOptionLabel(addressAttributes.type ?? '')
      ? address
      : [
          address,
          ...Object.entries(addressAttributes)
            .filter(([name]) => name !== 'type')
            .map(([name, value]) => name + '=' + value)
        ]
          .filter(Boolean)
          .join(' · ')
  const groups = [
    { title: t('detail.general'), fields: fields.filter(field => !field.path.startsWith(addressPrefix)) },
    { title: t('xmlFields.address'), fields: addressFields }
  ]
  const generalHint = fields.length ? t('xmlFields.generalHint') : undefined
  const generalDescription =
    root === 'hostdev' ? (
      <>
        <span className='text-warning'>{t('detail.passthrough')}</span> {generalHint}
      </>
    ) : (
      generalHint
    )
  return (
    <SettingsSections>
      {groups
        .filter((group, index) => index === 0 || group.fields.length > 0)
        .map((group, index) => (
          <SettingsSection
            key={group.title}
            title={group.title}
            description={index === 0 ? generalDescription : undefined}
            summary={index === 1 ? <span className='font-mono'>{addressSummary}</span> : undefined}
          >
            {!fields.length ? (
              <SettingsBlock className='text-sm text-foreground-muted'>{t('detail.noFields')}</SettingsBlock>
            ) : null}
            {group.fields.map(({ path, value, write }, fieldIndex) => {
              const key = id + '-' + index + '-' + fieldIndex
              const hostPath =
                path === 'hostdev.type' ? path + '.' + (doc.documentElement.getAttribute('mode') ?? 'subsystem') : path
              const hostOptions = supportedOptions?.[hostPath]
              const staticOptions = deviceFieldOptions(path, value)
              const options = hostOptions ?? staticOptions
              const shortList =
                staticOptions.length > 0 && staticOptions.length <= 4 && options.length > 0 && options.length <= 4
              const fixedBoolean =
                staticOptions.length === 2 &&
                (staticOptions.join(',') === 'yes,no' || staticOptions.join(',') === 'on,off')
              const useSegments = shortList && (!fixedBoolean || options.includes(value))
              const label = xmlFieldLabel(path)
              const fallbackLabel = path.split('.').slice(1).join(' · ') || path
              const fieldLabel = label
                ? t(`xmlFields.${label}`)
                : fallbackLabel.replace(
                    /(^| · )(\p{L})/gu,
                    (_, separator: string, letter: string) => separator + letter.toUpperCase()
                  )
              const memory = kibibyteFields.has(path)
              const change = (next: string) => {
                write(next)
                onChange(new XMLSerializer().serializeToString(doc.documentElement))
              }
              const control = useSegments ? (
                <OptionSegments
                  label={fieldLabel}
                  value={value}
                  options={options.map(option => ({ value: option, label: deviceOptionLabel(option) }))}
                  allowCustom={!fixedBoolean}
                  disabled={disabled}
                  onChange={change}
                />
              ) : null
              const fallback =
                options.length || hostOptions !== undefined ? (
                  <SingleSelectCombobox
                    id={key}
                    disabled={disabled}
                    value={value}
                    options={[...new Set([...options, ...(value ? [value] : [])])].map(option => ({
                      value: option,
                      label: deviceOptionLabel(option),
                      keywords: [option],
                      description:
                        memory && /^\d+$/.test(option)
                          ? t('xmlFields.memoryOption', { size: String(Number(option) / 1024) })
                          : undefined
                    }))}
                    createOption={query =>
                      query && !options.some(option => deviceOptionLabel(option).toLowerCase() === query.toLowerCase())
                        ? { value: query, label: query, description: t('xmlFields.useCustom') }
                        : null
                    }
                    placeholder={t('xmlFields.chooseOrType')}
                    onValueChange={change}
                  />
                ) : (
                  <Input
                    id={key}
                    value={value}
                    disabled={disabled}
                    onChange={event => change(event.target.value)}
                  />
                )
              return (
                <SettingsField
                  key={key}
                  controlId={key}
                  wide={/\.(path|file|dir|uuid|name|backend|dev|socket)$/.test(path)}
                  contentClassName={useSegments ? 'shrink max-w-full' : 'w-full max-w-72 shrink'}
                  className='[overflow-wrap:anywhere]'
                  label={fieldLabel}
                  description={
                    memory
                      ? t('xmlFields.memoryHint')
                      : hostOptions && t(hostOptions.length ? 'xmlFields.hostReported' : 'xmlFields.hostNone')
                  }
                >
                  {control ?? fallback}
                </SettingsField>
              )
            })}
          </SettingsSection>
        ))}
    </SettingsSections>
  )
}
