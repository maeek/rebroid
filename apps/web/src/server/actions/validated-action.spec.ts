import { describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { PublicActionError } from '@/server/errors/public-action-error'
import { actionId, actionInt, parseActionInput } from './validated-action'

vi.mock('@/server/observability/request-id', () => ({ getRequestId: () => 'request-id' }))
vi.mock('@/server/observability/logger', () => ({ logger: { error: vi.fn() } }))

const schema = z.strictObject({
  id: actionId,
  count: actionInt({ min: 1, max: 10 }),
  mode: z.enum(['a', 'b']).optional(),
  nested: z.object({ label: z.string().max(3) }).optional()
})

const rejection = (input: unknown, options?: Parameters<typeof parseActionInput>[2]) => {
  try {
    parseActionInput(schema, input, options)
  } catch (error) {
    return error
  }
  throw new Error('Expected the input to be rejected.')
}

describe('parseActionInput', () => {
  it('never exposes Zod messages, received values or expected types', () => {
    const error = rejection({ id: 42, count: '<script>', extra: 'secret-value' }) as PublicActionError
    const serialized = JSON.stringify({ message: error.message, fieldErrors: error.fieldErrors })
    expect(error.fieldErrors).toEqual({
      id: ['Enter a value of the expected type.'],
      count: ['Enter a value of the expected type.'],
      extra: ['Remove this unsupported field.']
    })
    expect(serialized).not.toMatch(/secret-value|<script>|expected (string|number)|Invalid input|received/i)
  })
})
