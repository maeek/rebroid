'use client'

import type { ReactNode } from 'react'
import { useFormatter, useLocale, useTranslations } from 'next-intl'
import { Badge, type BadgeTone } from '@/components/ui/badge'
import { Hint } from '@/components/ui/hint'
import { Section } from '@/components/ui/section'
import { asDynamicTranslator } from '@/i18n/dynamic-translator'
import { formatMemorySize } from '@/lib/format-bytes'
import { Findings } from '@/shared/ui/findings'
import type { VirtualMachineImportPlan } from '@/shared/contracts/virtual-machines'

type Disk = VirtualMachineImportPlan['disks'][number]
type Card = VirtualMachineImportPlan['interfaces'][number]
type Reach = VirtualMachineImportPlan['reach'][number]
type Presence = Disk['presence']

const presenceTones: Record<Presence, BadgeTone> = { found: 'success', missing: 'warning', unchecked: 'neutral' }

/** Whether the host is known to lack something without which libvirt does not start the machine. */
export const lacksParts = ({ disks, interfaces, reach }: VirtualMachineImportPlan) =>
  [...disks, ...interfaces, ...reach.flatMap(({ device }) => device ?? [])].some(
    ({ presence }) => presence === 'missing'
  )

/** What a part names on the host, as it is in the file. */
const Named = ({ children }: { children: ReactNode }) => (
  <span className='block font-mono text-xs [overflow-wrap:anywhere] text-foreground-muted'>{children}</span>
)

const PartRow = ({
  title,
  source,
  presence,
  children
}: {
  title: string
  source: string | null
  /** Null for a drive with nothing in it. */
  presence: Presence | null
  children?: ReactNode
}) => {
  const t = useTranslations('virtualMachines.import.parts')
  return (
    <li className='grid gap-1 py-3 first:pt-0 last:pb-0'>
      <div className='flex flex-wrap items-center justify-between gap-x-3 gap-y-1'>
        <span className='text-sm font-medium'>{title}</span>
        <Badge variant={presence ? presenceTones[presence] : 'neutral'}>
          {presence ? t(presence) : t('emptyDrive')}
        </Badge>
      </div>
      {source ? <Named>{source}</Named> : null}
      {children}
    </li>
  )
}

/** The disks and network cards of the file, and whether this host has what they need. */
export const ImportedParts = ({ plan }: { plan: VirtualMachineImportPlan }) => {
  const t = useTranslations('virtualMachines.import.parts')
  const format = useFormatter()
  const { disks, interfaces } = plan
  if (disks.length + interfaces.length === 0) return null
  const connection = ({ attachment }: Card) => {
    switch (attachment.kind) {
      case 'network':
        return t('network', { name: attachment.network ?? '' })
      case 'bridge':
        return t('bridge', { name: attachment.bridge ?? '' })
      case 'direct':
        return t('direct', { name: attachment.device ?? '' })
      default:
        return t('other', { type: attachment.type ?? '' })
    }
  }
  return (
    <Section
      surface='panel'
      title={t('title')}
    >
      <ul className='divide-y divide-surface-border/45'>
        {disks.map(({ target, device, source, presence, usedBy }) => (
          <PartRow
            key={target}
            title={t(device, { target })}
            source={source}
            presence={source === null ? null : presence}
          >
            {usedBy.length > 0 ? (
              <Hint
                tone='warning'
                title={t('inUse')}
              >
                {t('usedBy', { names: format.list(usedBy, { type: 'conjunction' }) })}
              </Hint>
            ) : null}
          </PartRow>
        ))}
        {interfaces.map((card, index) => (
          <PartRow
            key={card.mac ?? index}
            title={connection(card)}
            source={[card.model, card.mac].filter(Boolean).join(' · ') || t('card')}
            presence={card.presence}
          />
        ))}
      </ul>
      {lacksParts(plan) ? <Hint className='mt-4'>{t('missingHint')}</Hint> : null}
    </Section>
  )
}

/** What the parts that reach into the host are and may do, for the page and for the question before Create. */
export const ReachingParts = ({ reach }: { reach: readonly Reach[] }) => {
  const t = useTranslations('virtualMachines.import.reach')
  const text = asDynamicTranslator(t)
  const onHost = ({ device }: Reach) => {
    if (!device) return null
    if (device.presence === 'missing') return t('notOnHost')
    if (device.presence === 'unchecked' || !device.name) return t('notChecked')
    return t('onHost', { name: device.name })
  }
  return (
    <Findings
      findings={reach.map((item, index) => {
        // An orchestrator of a later release may know more kinds.
        const kind = t.has(`kinds.${item.kind}.title`) ? item.kind : 'other'
        return {
          id: String(index),
          tone: 'warning',
          title: text(`kinds.${kind}.title`),
          description: (
            <>
              {[text(`kinds.${kind}.description`), onHost(item)].filter(Boolean).join(' ')}
              {kind === 'other' ? <Named>{item.part}</Named> : null}
              {item.value ? <Named>{item.value}</Named> : null}
            </>
          )
        }
      })}
    />
  )
}

export const ReachSection = ({ reach }: { reach: readonly Reach[] }) => {
  const t = useTranslations('virtualMachines.import.reach')
  if (reach.length === 0) return null
  return (
    <Section
      surface='panel'
      title={t('title')}
      description={t('description')}
    >
      <ReachingParts reach={reach} />
    </Section>
  )
}

export const WarningsSection = ({ warnings }: Pick<VirtualMachineImportPlan, 'warnings'>) => {
  const t = useTranslations('virtualMachines.import.warnings')
  const locale = useLocale()
  const text = asDynamicTranslator(t)
  if (warnings.length === 0) return null
  return (
    <Section
      surface='panel'
      title={t('title')}
    >
      <Findings
        findings={warnings.map(({ code, value, limit }) => {
          const shown = (amount: string | null) =>
            code === 'memory' && amount !== null ? formatMemorySize(Number(amount), locale) : (amount ?? '')
          const values = { value: shown(value), limit: shown(limit) }
          const known = t.has(`codes.${code}.title`)
          return {
            id: code,
            tone: 'warning',
            title: known ? text(`codes.${code}.title`, values) : t('unknown', { code }),
            description: known ? text(`codes.${code}.description`, values) : value
          }
        })}
      />
    </Section>
  )
}

export const ChangesSection = ({ changes }: Pick<VirtualMachineImportPlan, 'changes'>) => {
  const t = useTranslations('virtualMachines.import.changes')
  const text = asDynamicTranslator(t)
  if (changes.length === 0) return null
  return (
    <Section
      surface='panel'
      title={t('title')}
    >
      <Findings
        findings={changes.map(({ code, from, to, holder }, index) => {
          const known = t.has(`codes.${code}.title`)
          const values = { from: from ?? '', to: to ?? t('hostDefault'), holder: holder ?? t('anotherMachine') }
          return {
            id: String(index),
            tone: 'info',
            title: known ? text(`codes.${code}.title`) : t('unknown', { code }),
            description: known ? text(`codes.${code}.description`, values) : [from, to].filter(Boolean).join(' → ')
          }
        })}
      />
    </Section>
  )
}
