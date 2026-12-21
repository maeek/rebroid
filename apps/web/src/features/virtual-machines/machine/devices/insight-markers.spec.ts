import { describe, expect, it } from 'vitest'
import { insightMarkers, pendingCount } from './insight-markers'
import type { VirtualMachineCompatibility, VirtualMachinePendingChanges } from '@/shared/contracts/virtual-machines'

const pending: VirtualMachinePendingChanges = {
  running: true,
  xml: null,
  changes: [
    {
      scope: 'device',
      id: 'disk:vda',
      kind: 'disk',
      summary: 'vda',
      area: null,
      change: 'changed',
      fields: [{ name: 'readonly', running: 'false', next: 'true' }]
    },
    {
      scope: 'setting',
      id: 'setting:processor',
      kind: null,
      summary: null,
      area: 'processor',
      change: 'changed',
      fields: [{ name: 'vcpus', running: '2', next: '4' }]
    },
    {
      scope: 'setting',
      id: 'setting:platform',
      kind: null,
      summary: null,
      area: 'platform',
      change: 'changed',
      fields: [{ name: 'machine', running: 'pc-q35-8.2', next: 'pc-q35-9.2' }]
    }
  ]
}

const check = (subject: string, status: VirtualMachineCompatibility['checks'][number]['status']) => ({
  subject,
  path: 'some.path',
  value: 'value',
  status
})

const compatibility = {
  checks: [
    check('video:0', 'unsupported'),
    check('setting:cpu', 'unsupported'),
    check('setting:launchSecurity', 'unsupported'),
    check('disk:vda', 'supported'),
    check('interface:52:54:00:00:00:01', 'unknown')
  ]
} as VirtualMachineCompatibility

describe('insight markers', () => {
  it('marks devices and panels with what waits for the next start', () => {
    const markers = insightMarkers(pending, undefined)
    expect(markers.devices.get('disk:vda')?.pending?.id).toBe('disk:vda')
    expect(markers.sections.get('cpu')?.pending?.id).toBe('setting:processor')
    expect(markers.sections.has('ram')).toBe(false)
    expect(markers.platform?.id).toBe('setting:platform')
    expect(pendingCount(pending)).toBe(3)
  })

  it('has nothing pending for a stopped machine', () => {
    const markers = insightMarkers({ running: false, changes: pending.changes, xml: null }, undefined)
    expect(markers.devices.size).toBe(0)
    expect(markers.platform).toBeNull()
    expect(pendingCount({ running: false, changes: pending.changes, xml: null })).toBe(0)
  })

  it('marks only unsupported values, and keeps settings without a row apart', () => {
    const markers = insightMarkers(undefined, compatibility)
    expect(markers.devices.get('video:0')?.unsupported).toHaveLength(1)
    expect(markers.devices.has('disk:vda')).toBe(false)
    expect(markers.devices.has('interface:52:54:00:00:00:01')).toBe(false)
    expect(markers.sections.get('cpu')?.unsupported.map(item => item.subject)).toEqual(['setting:cpu'])
    expect(markers.unsupportedElsewhere.map(item => item.subject)).toEqual(['setting:launchSecurity'])
  })
})
