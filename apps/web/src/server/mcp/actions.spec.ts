import { describe, expect, it, vi } from 'vitest'
import { namedActions } from '@/server/public-api/named-actions'
import { actionAreas } from './action-areas'
import { answerFields } from './run-action'

vi.mock('next/cache', () => ({ revalidatePath: vi.fn(), updateTag: vi.fn(), revalidateTag: vi.fn() }))

const reads = namedActions.filter(({ op }) => op.method === 'GET')

describe('the actions of an assistant', () => {
  it('say for each read what a short answer shows', () => {
    expect(reads.filter(({ short }) => !short?.length).map(({ name }) => name)).toEqual([])
  })

  it('show only fields that the answer has', () => {
    const wrong = reads.flatMap(action => {
      const known = answerFields(action)
      // A record has keys of its own.
      const paths = known.size === 0 ? [] : (action.short ?? [])
      return paths.filter(path => !known.has(path)).map(path => `${action.name}: ${path}`)
    })
    expect(wrong).toEqual([])
  })

  it('have a text for each area and for no other', () => {
    const areas = new Set(namedActions.map(({ name }) => name.split('.')[0]))
    expect(Object.keys(actionAreas).toSorted()).toEqual([...areas].toSorted())
  })
})
