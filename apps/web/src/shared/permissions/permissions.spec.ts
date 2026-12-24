import { permissionIds } from '@rebroid/core/access/permissions'
import { describe, expect, it } from 'vitest'
import en from '@/i18n/messages/en/settingsUsers.json'
import pl from '@/i18n/messages/pl/settingsUsers.json'
import { allPermissionIds, permissionCategories, permissionDefinitions } from './permissions'

describe('permission definitions', () => {
  it('define every shared permission id once, in the shared order', () => {
    expect(allPermissionIds).toEqual([...permissionIds])
  })

  it.each([
    ['English', en],
    ['Polish', pl]
  ])('have %s text for every id and category, and for nothing else', (_language, messages) => {
    expect(Object.keys(messages.permission).toSorted()).toEqual(allPermissionIds.toSorted())
    expect(Object.keys(messages.permissionCategory).toSorted()).toEqual(Object.keys(permissionCategories).toSorted())
    for (const { name, description } of Object.values(messages.permission)) {
      expect(name).not.toBe('')
      expect(description).not.toBe('')
    }
  })

  it('read the same in the definitions and the English text', () => {
    for (const { id, name, description } of permissionDefinitions)
      expect(en.permission[id]).toEqual({ name, description })
  })
})
