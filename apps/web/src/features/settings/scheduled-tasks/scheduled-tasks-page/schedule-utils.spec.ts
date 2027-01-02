import { describe, expect, it } from 'vitest'
import { defaultForm, groupByCapability, normalizePayload, taskHostsOf } from './schedule-utils'

describe('scheduled task payloads', () => {
  it('uses the default retention for each cleanup action until edited', () => {
    const history = defaultForm('clean_workflow_history')
    expect(normalizePayload(history)).toEqual({ retentionDays: 7 })
    expect(normalizePayload({ ...history, payload: { retentionDays: 3 } })).toEqual({ retentionDays: 3 })
    expect(normalizePayload(defaultForm('clean_image_build_history'))).toEqual({ retentionDays: 30 })
    expect(normalizePayload(defaultForm('clean_runtime_logs'))).toEqual({ retentionDays: 30 })
  })

  it('sends the agents of a Docker task only once somebody chose them', () => {
    const images = defaultForm('prune_images')
    expect(normalizePayload({ ...images, payload: { danglingOnly: true } })).toBeNull()
    expect(normalizePayload({ ...images, payload: { hosts: 'all' } })).toEqual({ hosts: 'all' })
    expect(taskHostsOf(null, { defaultHosts: 'own' })).toEqual(['local'])
    expect(taskHostsOf({}, { defaultHosts: 'all' })).toBe('all')
    expect(taskHostsOf({ hosts: ['local'] }, { defaultHosts: 'all' })).toEqual(['local'])
  })

  it('groups by feature in the order of the Features page and puts an unknown action last', () => {
    const items = [
      { id: 'gone', capability: undefined },
      { id: 'containers', capability: 'feature.container-workspaces' as const },
      { id: 'machines', capability: 'feature.virtual-machines' as const },
      { id: 'docker-2', capability: 'feature.docker' as const },
      { id: 'docker-1', capability: 'feature.docker' as const }
    ]
    expect(groupByCapability(items, item => item.capability).map(({ id }) => id)).toEqual([
      'docker-2',
      'docker-1',
      'machines',
      'containers',
      'gone'
    ])
  })
})
