import { permissionIds } from '@rebroid/core/access/permissions'
import { describe, expect, it } from 'vitest'
import { allPermissionIds } from './permissions'

describe('permission definitions', () => {
  it('define every shared permission id once, in the shared order', () => {
    expect(allPermissionIds).toEqual([...permissionIds])
  })
})
