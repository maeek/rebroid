import { describe, expect, it } from 'vitest'
import en from '@/i18n/messages/en/settingsUsers.json'
import pl from '@/i18n/messages/pl/settingsUsers.json'
import zh from '@/i18n/messages/zh/settingsUsers.json'
import { allAreas } from './access-areas'
import { levelsOf } from './access-levels'
import { allPermissionIds } from './permissions'

describe('permission texts', () => {
  it.each([
    ['English', en],
    ['Polish', pl],
    ['Chinese', zh]
  ])('exist in %s for every permission, area, level and section, and for nothing else', (_language, messages) => {
    expect(Object.keys(messages.permission).toSorted()).toEqual(allPermissionIds.toSorted())
    for (const { name, description } of Object.values(messages.permission)) {
      expect(name).not.toBe('')
      expect(description).not.toBe('')
    }
    expect(Object.entries(messages.permissionArea).map(([id, { summary }]) => [id, Object.keys(summary)])).toEqual(
      allAreas.map(area => [area.id, levelsOf(area)])
    )
    expect(Object.keys(messages.permissionSection).toSorted()).toEqual(
      allAreas.flatMap(area => area.sections.flatMap(({ id }) => id ?? [])).toSorted()
    )
  })

  it.each([en, pl, zh])('give the permissions of an area different names', messages => {
    for (const area of allAreas) {
      const names = area.sections.flatMap(({ permissions }) =>
        permissions.map(({ id }) => messages.permission[id].name)
      )
      expect(new Set(names).size).toBe(names.length)
    }
  })
})
