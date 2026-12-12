import { describe, expect, it } from 'vitest'
import { flattenRowGroups, groupRowsByLabel } from './data-grid-row-entries'
import type { DataGridRow } from './data-grid-features'

type Item = { state: string }
const row = (id: string, state: string) => ({ id, original: { state } }) as DataGridRow<Item>
const rows = [row('a', 'Running'), row('b', 'Stopped'), row('c', 'Running')]

describe('flattenRowGroups', () => {
  it('lists rows in order when the grid is not grouped', () => {
    const { list, indexById } = flattenRowGroups(rows, undefined)
    expect(list.map(entry => entry.key)).toEqual(['a', 'b', 'c'])
    expect(indexById.get('c')).toBe(2)
  })

  it('puts each group header before its rows, in the order groups first appear', () => {
    const { list, indexById } = flattenRowGroups(rows, item => item.state)
    expect(list.map(entry => entry.key)).toEqual(['group:Running', 'a', 'c', 'group:Stopped', 'b'])
    expect(list[0]).toMatchObject({ kind: 'group', count: 2 })
    expect(indexById.get('b')).toBe(4)
  })
})

describe('groupRowsByLabel', () => {
  it('collects the rows under each label', () => {
    const { list } = flattenRowGroups(rows, item => item.state)
    const groups = groupRowsByLabel(list, rows, true)
    expect([...groups.keys()]).toEqual(['Running', 'Stopped'])
    expect(groups.get('Running')?.map(item => item.id)).toEqual(['a', 'c'])
  })

  it('keeps one unlabelled group when the grid is not grouped or empty', () => {
    expect([...groupRowsByLabel([], [], true).keys()]).toEqual([undefined])
    expect(groupRowsByLabel(flattenRowGroups(rows, undefined).list, rows, false).get(undefined)).toBe(rows)
  })
})
