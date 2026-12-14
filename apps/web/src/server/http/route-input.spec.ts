import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { parseRouteQuery, routeGridQuery } from './route-input'

describe('parseRouteQuery', () => {
  it('parses the last value of each query parameter from a request or URL', () => {
    const schema = z.object({ page: z.coerce.number() })
    expect(parseRouteQuery(new Request('http://localhost/x?page=1&page=2'), schema)).toEqual({ page: 2 })
    expect(parseRouteQuery(new URL('http://localhost/x?page=3'), schema)).toEqual({ page: 3 })
  })

  it('rejects invalid queries as a 400 validation error with the given message', () => {
    expect(() =>
      parseRouteQuery(new URL('http://localhost/x?page=a'), z.object({ page: z.literal('1') }), 'Bad page.')
    ).toThrow(expect.objectContaining({ message: 'Bad page.', code: 'validation', status: 400 }))
  })
})

describe('routeGridQuery', () => {
  it('accepts up to 20 bounded parameters', () => {
    const params = (count: number) => Object.fromEntries(Array.from({ length: count }, (_, i) => [`p${i}`, 'v']))
    expect(routeGridQuery.safeParse(params(20)).success).toBe(true)
    expect(routeGridQuery.safeParse(params(21)).success).toBe(false)
    expect(routeGridQuery.safeParse({ ['k'.repeat(65)]: 'v' }).success).toBe(false)
    expect(routeGridQuery.safeParse({ k: 'v'.repeat(501) }).success).toBe(false)
  })
})
