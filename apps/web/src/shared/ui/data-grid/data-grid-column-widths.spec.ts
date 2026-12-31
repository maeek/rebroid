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

describe('growColumns', () => {
  it('stops a column at two and a half times its size and leaves the rest empty', () => {
    expect(growColumns(columns, {}, {}, 4000)).toEqual({ name: 500, image: 500 })
  })
})
