import { describe, expect, it } from 'vitest'
import { registryAccess, resolveRegistryView } from './registry-access'

const both = { library: true, review: true }

describe('registry sections', () => {
  it('opens the library by default and review only on request', () => {
    expect(resolveRegistryView(both, undefined)).toBe('library')
    expect(resolveRegistryView(both, 'review')).toBe('review')
    expect(resolveRegistryView(both, ['library'])).toBe('library')
  })
  it('keeps a library-only account out of review', () => {
    expect(resolveRegistryView({ library: true, review: false }, 'review')).toBe('library')
  })
  it('sends a review-only account to review without a view', () => {
    expect(resolveRegistryView({ library: false, review: true }, undefined)).toBe('review')
  })
  it('has no section without either permission', () => {
    expect(resolveRegistryView({ library: false, review: false }, 'review')).toBeNull()
  })
  it('derives access from permissions and the administrator flag', () => {
    expect(registryAccess({}, false)).toEqual({ library: false, review: false })
    expect(registryAccess({ 'apks:review': true }, false)).toEqual({ library: false, review: true })
    expect(registryAccess({ 'applications:create': true }, false)).toEqual({ library: true, review: false })
    expect(registryAccess({}, true).library).toBe(true)
  })
})
