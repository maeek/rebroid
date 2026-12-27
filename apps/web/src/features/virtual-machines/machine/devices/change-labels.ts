'use client'

import { useTranslations } from 'next-intl'
import { xmlFieldLabel } from './xml-device-field-options'
import type { ChangeListLabels } from './change-list'
import type { ReviewField, ReviewGroup } from './definition-review-model'
import type { VirtualMachinePendingChange } from '@/shared/contracts/virtual-machines'

export type DevicesT = ReturnType<typeof useTranslations<'virtualMachines.machine.devices'>>

const typedXmlFields: Record<string, string> = {
  'disk.device': 'disk.device',
  'disk.target.dev': 'disk.target',
  'disk.target.bus': 'disk.bus',
  'disk.driver.type': 'disk.format',
  'disk.type': 'disk.sourceType',
  'disk.source.file': 'disk.file',
  'disk.source.pool': 'disk.pool',
  'disk.source.volume': 'disk.volume',
  'disk.readonly': 'disk.readOnly',
  'interface.mac.address': 'interface.mac',
  'interface.type': 'interface.sourceType',
  'interface.source.network': 'interface.network',
  'interface.source.bridge': 'interface.bridge',
  'interface.model.type': 'interface.model',
  'graphics.type': 'graphics.type',
  'graphics.listen.type': 'graphics.listen',
  'graphics.listen.address': 'graphics.address',
  'graphics.port': 'graphics.port'
}

const words = (value: string) => value.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, c => c.toUpperCase())

/** What a group of the review is about: a part of the editor, or an element of the XML. */
export const groupTitle = (group: ReviewGroup, t: DevicesT) => {
  if (group.kind === 'domain') return group.name ? words(group.name) : t('editor.domainXml')
  if (group.kind === 'cpu' || group.kind === 'ram' || group.kind === 'boot') return t(`editor.${group.kind}`)
  return t(`kinds.${group.kind}`)
}

/** The editor's name for a setting of the review, or its path in the XML in words. */
export const reviewFieldLabel = (field: ReviewField, group: ReviewGroup, t: DevicesT) => {
  const path = field.path.replace(/\[\d+\]/g, '')
  const xmlLabel = xmlFieldLabel(path)
  let label = words(field.path.split('.').slice(1).join(' · ') || field.path)
  if (field.source === 'resource') label = t(`resources.${path}` as never)
  else if (field.source === 'tuning') label = t(`editor.${path === 'boot' ? 'bootOrder' : path}` as never)
  else if (field.source === 'typed' && t.has(`fields.${group.kind}.${path}` as never))
    label = t(`fields.${group.kind}.${path}` as never)
  else if (xmlLabel) label = t(`xmlFields.${xmlLabel}`)
  else if (typedXmlFields[path]) label = t(`fields.${typedXmlFields[path]}` as never)
  else if (path === 'vcpu') label = t('resources.vcpus')
  else if (path === 'memory') label = t('resources.memoryMiB')
  else if (path === 'cpu.mode') label = t('editor.model')
  else if (path === 'cpu.topology.sockets') label = t('editor.sockets')
  else if (path === 'cpu.topology.threads') label = t('editor.threads')
  else if (path === 'os.boot.dev') label = t('editor.bootOrder')
  const repeated = field.path.match(/\[\d+\]/g)
  if (repeated && !label.includes('[')) label += ` ${repeated.join(' ')}`
  return label
}

/** The editor's name for a setting that waits for the next start, or its key in words. */
export const pendingFieldLabel = ({ kind }: VirtualMachinePendingChange, name: string, t: DevicesT) => {
  if (kind && t.has(`fields.${kind}.${name}` as never)) return t(`fields.${kind}.${name}` as never)
  if (t.has(`resources.${name}` as never)) return t(`resources.${name}` as never)
  return words(name)
}

/** The words around a list of changes. */
export const useChangeLabels = (): ChangeListLabels => {
  const r = useTranslations('virtualMachines.machine.devices.review')
  return {
    status: { add: r('add'), remove: r('remove'), update: r('update') },
    before: r('before'),
    after: r('after'),
    empty: r('emptyValue')
  }
}
