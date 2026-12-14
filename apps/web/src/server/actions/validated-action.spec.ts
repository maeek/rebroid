import { describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { PublicActionError } from '@/server/errors/public-action-error'
import { runSafeAction } from './safe-action'
import { actionId, actionInt, invalidActionInputMessage, parseActionInput } from './validated-action'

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
  it('returns the parsed value for valid input', () => {
    expect(parseActionInput(schema, { id: 'device-1', count: 3, mode: 'a' })).toEqual({
      id: 'device-1',
      count: 3,
      mode: 'a'
    })
  })

  it('throws a validation error keyed by field path with generic messages', () => {
    const error = rejection({ id: 'has space', count: 11, mode: 'c', nested: { label: 'long' } })
    expect(error).toBeInstanceOf(PublicActionError)
    expect(error).toMatchObject({
      message: invalidActionInputMessage,
      code: 'validation',
      status: 400,
      fieldErrors: {
        id: ['Enter a value in the expected format.'],
        count: ['Enter a smaller or shorter value.'],
        mode: ['Choose an allowed value.'],
        'nested.label': ['Enter a smaller or shorter value.']
      }
    })
  })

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

  it('reports a non-object input against the input as a whole', () => {
    expect(rejection(null)).toMatchObject({ fieldErrors: { input: ['Enter a value of the expected type.'] } })
  })

  it('uses the action summary and field messages when given', () => {
    expect(
      rejection({ id: 'device', count: 0 }, { message: 'Choose 1 to 10.', fieldMessages: { count: 'Use 1 to 10.' } })
    ).toMatchObject({ message: 'Choose 1 to 10.', fieldErrors: { count: ['Use 1 to 10.'] } })
  })

  it('bounds the number and length of reported fields', () => {
    const many = z.record(z.string(), z.number())
    const input = Object.fromEntries(Array.from({ length: 50 }, (_, index) => [`${index}${'k'.repeat(200)}`, 'x']))
    try {
      parseActionInput(many, input)
    } catch (error) {
      const fields = Object.keys((error as PublicActionError).fieldErrors ?? {})
      expect(fields).toHaveLength(20)
      expect(fields.every(field => field.length <= 120)).toBe(true)
      return
    }
    throw new Error('Expected the input to be rejected.')
  })

  it('becomes the usual failure result inside runSafeAction without running the operation', async () => {
    const operation = vi.fn()
    const result = await runSafeAction(() => {
      const input = parseActionInput(schema, { id: '', count: 1 })
      return operation(input)
    })
    expect(result).toEqual({
      ok: false,
      requestId: 'request-id',
      error: {
        message: invalidActionInputMessage,
        code: 'validation',
        status: 400,
        requestId: 'request-id',
        fieldErrors: { id: ['Enter a larger or longer value.'] }
      }
    })
    expect(operation).not.toHaveBeenCalled()
  })
})

describe('parseActionInput options', () => {
  it('uses the requested status and can omit field errors', () => {
    const idSchema = z.object({ id: z.string().min(1) })
    let thrown: unknown
    try {
      parseActionInput(idSchema, { id: '' }, { message: 'Bad input.', status: 422, reportFields: false })
    } catch (error) {
      thrown = error
    }
    expect(thrown).toBeInstanceOf(PublicActionError)
    expect(thrown).toMatchObject({ message: 'Bad input.', code: 'validation', status: 422, fieldErrors: undefined })
  })
})

describe('actionId', () => {
  it.each(['', ' ', 'a b', 'tab\there', 'line\nbreak', 'nul\u0000', 'x'.repeat(257)])('rejects %j', value => {
    expect(actionId.safeParse(value).success).toBe(false)
  })

  it.each(['98a530d6-a45d-466a-9cb4-c023067c4971', 'local-ollama', 'sha256:abc', 'redroid/redroid:14'])(
    'accepts %s',
    value => {
      expect(actionId.safeParse(value).success).toBe(true)
    }
  )
})
