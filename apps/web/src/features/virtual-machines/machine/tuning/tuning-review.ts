import { cpuListText, lifecycleEvents, memoryLimitKeys, type BandwidthDraft, type TuningDraft } from './tuning-model'
import type { ChangeListField, ChangeListItem } from '@/shared/ui/change-list/change-list'

type Translate = (key: string, values?: Record<string, string | number>) => string

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

const mib = (kib: number | null) => (kib === null ? null : `${Math.round(kib / 1024).toLocaleString()} MiB`)

/**
 * The tuning a draft changes, as review cards: one per part of the tuning editor, each value before and after in
 * the words the editor uses.
 */
export const tuningReview = (saved: TuningDraft, draft: TuningDraft, t: Translate, tag: string): ChangeListItem[] => {
  const items: ChangeListItem[] = []
  const field = (id: string, label: string, before: string | null, after: string | null): ChangeListField[] =>
    before === after ? [] : [{ id, label, before, after }]
  const push = (id: string, title: string, fields: ChangeListField[], subtitle?: string) => {
    if (fields.length) items.push({ id: `tuning:${id}`, title, subtitle, status: 'update', tag, fields })
  }
  const cpus = (list: readonly number[]) => (list.length ? cpuListText(list) : t('pinning.any'))
  const number = (value: number | null) => (value === null ? null : value.toLocaleString())

  push('scheduling', t('sections.scheduling'), [
    ...field('vcpus', t('fields.vcpus'), number(saved.vcpus), number(draft.vcpus)),
    ...field('shares', t('fields.cpuShares'), number(saved.cpuShares), number(draft.cpuShares)),
    ...field(
      'cap',
      t('fields.cpuCap'),
      saved.vcpuCapPercent === null ? t('noLimit') : `${saved.vcpuCapPercent}%`,
      draft.vcpuCapPercent === null ? t('noLimit') : `${draft.vcpuCapPercent}%`
    )
  ])

  const vcpus = [...new Set([...Object.keys(saved.vcpuPins), ...Object.keys(draft.vcpuPins)].map(Number))].sort(
    (a, b) => a - b
  )
  const iothreads = [...new Set([...saved.iothreads, ...draft.iothreads])].sort((a, b) => a - b)
  push('pinning', t('sections.pinning'), [
    ...vcpus.flatMap(vcpu =>
      same(saved.vcpuPins[vcpu] ?? [], draft.vcpuPins[vcpu] ?? [])
        ? []
        : field(
            `vcpu:${vcpu}`,
            t('pinning.vcpu', { number: vcpu }),
            cpus(saved.vcpuPins[vcpu] ?? []),
            cpus(draft.vcpuPins[vcpu] ?? [])
          )
    ),
    ...(same(saved.emulatorPin, draft.emulatorPin)
      ? []
      : field('emulator', t('pinning.emulator'), cpus(saved.emulatorPin), cpus(draft.emulatorPin))),
    ...iothreads.flatMap(id => {
      const before = saved.iothreads.includes(id) ? cpus(saved.iothreadPins[id] ?? []) : null
      const after = draft.iothreads.includes(id) ? cpus(draft.iothreadPins[id] ?? []) : null
      return field(`iothread:${id}`, t('pinning.iothread', { number: id }), before, after)
    })
  ])

  push('memory', t('sections.memory'), [
    ...field('balloon', t('fields.balloon'), mib(saved.memoryKib), mib(draft.memoryKib)),
    ...field(
      'stats',
      t('fields.statsPeriod'),
      saved.memoryStatsPeriod === null ? null : `${saved.memoryStatsPeriod} s`,
      draft.memoryStatsPeriod === null ? null : `${draft.memoryStatsPeriod} s`
    ),
    ...memoryLimitKeys.flatMap(key =>
      field(
        key,
        t(`fields.limits.${key}`),
        mib(saved.memoryLimits[key]) ?? t('noLimit'),
        mib(draft.memoryLimits[key]) ?? t('noLimit')
      )
    ),
    ...field(
      'numaMode',
      t('fields.numaMode'),
      saved.numaMode ? t(`numaModeLabels.${saved.numaMode}`) : null,
      draft.numaMode ? t(`numaModeLabels.${draft.numaMode}`) : null
    ),
    ...field(
      'numaNodes',
      t('fields.numaNodes'),
      saved.numaNodes.length ? cpuListText(saved.numaNodes) : null,
      draft.numaNodes.length ? cpuListText(draft.numaNodes) : null
    )
  ])

  const rate = (limit: BandwidthDraft) =>
    limit
      ? `${limit.average.toLocaleString()} KiB/s · ${t('shaping.peak')} ${limit.peak.toLocaleString()} · ${t('shaping.burst')} ${limit.burst.toLocaleString()} KiB`
      : t('shaping.unlimited')
  for (const [mac, next] of Object.entries(draft.interfaces)) {
    const before = saved.interfaces[mac]
    push(
      `shaping:${mac}`,
      t('sections.shaping'),
      [
        ...field('inbound', t('shaping.inbound'), rate(before?.inbound ?? null), rate(next.inbound)),
        ...field('outbound', t('shaping.outbound'), rate(before?.outbound ?? null), rate(next.outbound))
      ],
      mac
    )
  }

  push(
    'events',
    t('sections.events'),
    lifecycleEvents.flatMap(event =>
      field(
        event,
        t(`events.${event}`),
        saved.lifecycle[event] ? t(`actions.${saved.lifecycle[event]}`) : null,
        draft.lifecycle[event] ? t(`actions.${draft.lifecycle[event]}`) : null
      )
    )
  )
  return items
}
