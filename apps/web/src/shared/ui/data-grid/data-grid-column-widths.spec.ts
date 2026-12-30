import { describe, expect, it } from 'vitest'
import { growColumns } from './data-grid-column-widths'
import type { DataGridColumnDef } from './data-grid-features'

type Row = { name: string }

const columns: DataGridColumnDef<Row>[] = [
  { id: '__select', size: 32, enableResizing: false },
  { id: 'name', size: 200, meta: { mobile: 'title' } },
  { id: 'image', size: 200 },
  { id: 'created', size: 100, meta: { kind: 'time' } }
]
const total = (sizing: Record<string, number>) => 32 + sizing.name + sizing.image + (sizing.created ?? 100)

describe('growColumns', () => {
  it('gives the room that is left to the text columns, twice as much to the title', () => {
    const sizing = growColumns(columns, {}, {}, 832)
    expect(sizing).toEqual({ name: 400, image: 300 })
    expect(total(sizing)).toBe(832)
  })

  it('stops a column at two and a half times its size and leaves the rest empty', () => {
    expect(growColumns(columns, {}, {}, 4000)).toEqual({ name: 500, image: 500 })
  })

  it('keeps a column at its size that does not grow, and gives its share to the others', () => {
    const short: DataGridColumnDef<Row> = { id: 'host', size: 120, meta: { grow: false } }
    expect(growColumns([short, ...columns], {}, {}, 952)).toEqual({ name: 400, image: 300 })
  })

  it('leaves a table that does not fit, a chosen width and a hidden column alone', () => {
    expect(growColumns(columns, {}, {}, 400)).toEqual({})
    expect(growColumns(columns, {}, { name: 220 }, 602)).toEqual({ name: 220, image: 250 })
    expect(growColumns(columns, { image: false }, {}, 432)).toEqual({ name: 300 })
  })
})
