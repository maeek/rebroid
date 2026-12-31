import { describe, expect, it } from 'vitest'
import { auditRetentionCutoff } from './audit-model'

describe('audit model', () => {
  it('returns null for disabled retention and cutoff for valid retention', () => {
    expect(auditRetentionCutoff(0, Date.UTC(2026, 0, 31))).toBeNull()
    expect(auditRetentionCutoff(30, Date.UTC(2026, 0, 31))).toBe('2026-01-01T00:00:00.000Z')
  })
})
