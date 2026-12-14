import { expect, it } from 'vitest'
import { auditActorLabel } from './actor-label'

it('labels an actor by name, then username, then id', () => {
  expect(auditActorLabel({ id: 'id-1', name: 'Ada', username: 'ada' })).toBe('Ada')
  expect(auditActorLabel({ id: 'id-1', name: '', username: 'ada' })).toBe('ada')
  expect(auditActorLabel({ id: 'id-1', name: null, username: null })).toBe('id-1')
})
