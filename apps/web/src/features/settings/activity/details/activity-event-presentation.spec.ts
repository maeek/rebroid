import { createFormatter, createTranslator } from 'next-intl'
import { describe, expect, it } from 'vitest'
import { formats } from '@/i18n/formats'
import { loadMessages } from '@/i18n/load-messages'
import { createFormatters } from '@/lib/formatters'
import { auditMessageLookup } from '@/shared/model/audit-event-presentation'
import { previewAuditEvent } from '../activity-preview-data'
import { activityEventDataFields, activityEventSummary, activityMachine } from './activity-event-presentation'
import type { Locale } from '@/i18n/locales'

const textFor = (locale: Locale) => {
  const messages = loadMessages(locale)
  return {
    t: createTranslator({ locale, messages, namespace: 'settingsActivity' }),
    audit: auditMessageLookup(messages.audit),
    formatters: createFormatters(locale, createFormatter({ locale, formats, timeZone: 'UTC' }))
  }
}

describe('activity event presentation', () => {
  const english = textFor('en')

  it('summarizes events whose action ends in a known verb', () => {
    expect(activityEventSummary(previewAuditEvent, english)).toBe('Alex Morgan updated Nightly inventory sync')
    expect(activityEventSummary({ ...previewAuditEvent, outcome: 'failure' }, english)).toBe(
      'Alex Morgan could not update Nightly inventory sync'
    )
    expect(activityEventSummary({ ...previewAuditEvent, action: 'auth.login.success' }, english)).toBeNull()
  })

  it('summarizes events in the active language', () => {
    const polish = textFor('pl')
    expect(activityEventSummary(previewAuditEvent, polish)).toBe('Alex Morgan: zaktualizowano Nightly inventory sync')
    expect(activityEventSummary({ ...previewAuditEvent, outcome: 'failure' }, polish)).toBe(
      'Alex Morgan: nie udało się zaktualizować Nightly inventory sync'
    )
    expect(
      activityEventSummary(
        {
          ...previewAuditEvent,
          action: 'application.start',
          resourceLabel: null,
          resourceType: null,
          resourceId: null
        },
        polish
      )
    ).toBe('Alex Morgan: uruchomiono')
  })

  it('lists recorded fields with readable durations and sizes', () => {
    expect(
      activityEventDataFields(
        {
          longOperationTimeoutMs: 1_800_000,
          slowRequestWarningMs: 5000,
          reclaimedBytes: 1_288_490_188,
          name: 'nightly',
          schedule: { time: '03:00' }
        },
        english.formatters
      )
    ).toEqual([
      { key: 'longOperationTimeoutMs', value: '1800000', hint: '30 min' },
      { key: 'slowRequestWarningMs', value: '5000', hint: '5 s' },
      { key: 'reclaimedBytes', value: '1288490188', hint: '1.20 GB' },
      { key: 'name', value: 'nightly' },
      { key: 'schedule', value: '{"time":"03:00"}' }
    ])
  })

  it('formats recorded numbers in the active language', () => {
    expect(activityEventDataFields({ waitMs: 1_500, reclaimedBytes: 1_288_490_188 }, textFor('pl').formatters)).toEqual(
      [
        { key: 'waitMs', value: '1500', hint: '1,5 s' },
        { key: 'reclaimedBytes', value: '1288490188', hint: '1,20 GB' }
      ]
    )
  })
})

describe('the virtual machine of an event', () => {
  const machine = { kind: 'virtual-machine', hostId: 'lab', id: 'uuid', name: 'Build server' }

  it('is the machine that changed, by its name in Rebroid', () => {
    const event = {
      ...previewAuditEvent,
      resourceType: 'virtual_machine',
      resourceId: 'lab/uuid',
      resourceLabel: 'vm-1'
    }
    expect(activityMachine({ ...event, details: { displayName: 'Build server' } })).toEqual(machine)
    expect(activityMachine({ ...event, details: {} })?.name).toBe('vm-1')
    expect(activityMachine({ ...event, resourceId: 'uuid' })).toBeNull()
  })

  it('is the machine a workflow was run on, never a device', () => {
    const target = { targetHostId: 'lab', targetDeviceId: 'uuid', targetName: 'Build server' }
    const event = { ...previewAuditEvent, action: 'automation.run', resourceType: 'automation' }
    expect(activityMachine({ ...event, details: { ...target, targetKind: 'virtual-machine' } })).toEqual(machine)
    expect(activityMachine({ ...event, details: { targetDeviceId: 'phone' } })).toBeNull()
    const workspace = { targetKind: 'container-workspace', targetDeviceId: 'w1', targetName: 'Firefox' }
    expect(activityMachine({ ...event, details: workspace })).toEqual({
      kind: 'container-workspace',
      id: 'w1',
      name: 'Firefox'
    })
  })
})
