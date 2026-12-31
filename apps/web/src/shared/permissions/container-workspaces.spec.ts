import { describe, expect, it } from 'vitest'
import { areaOf } from './access-areas'
import { allPermissionIds, defaultUserPermissions, fullPermissions } from './permissions'

describe('container workspace permission ids', () => {
  const ids = allPermissionIds.filter(id => id.startsWith('container-workspaces:'))

  it('are in their own area, granted by full permissions and never by default', () => {
    expect(ids).toHaveLength(6)
    for (const id of ids) {
      expect(areaOf(id)).toBe('containers')
      expect(fullPermissions[id]).toBe(true)
      expect(defaultUserPermissions[id]).toBeUndefined()
    }
  })
})
