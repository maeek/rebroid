import { describe, expect, it } from 'vitest'
import { registryAccess, registryViews, resolveRegistryView } from './registry-access'

const both = { library: true, review: true, templates: false }

describe('registry sections', () => {
  it('opens the library by default and review only on request', () => {
    expect(resolveRegistryView(both, undefined)).toBe('library')
    expect(resolveRegistryView(both, 'review')).toBe('review')
    expect(resolveRegistryView(both, ['library'])).toBe('library')
  })
  it('keeps a library-only account out of review', () => {
    expect(resolveRegistryView({ library: true, review: false, templates: false }, 'review')).toBe('library')
  })
  it('sends a review-only account to review without a view', () => {
    expect(resolveRegistryView({ library: false, review: true, templates: false }, undefined)).toBe('review')
  })
  it('has no section without either permission', () => {
    expect(resolveRegistryView({ library: false, review: false, templates: false }, 'review')).toBeNull()
  })
  it('derives access from permissions and the administrator flag', () => {
    expect(registryAccess({}, false)).toEqual({ library: false, review: false, templates: false })
    expect(registryAccess({ 'apks:review': true }, false)).toEqual({ library: false, review: true, templates: false })
    expect(registryAccess({ 'applications:create': true }, false)).toEqual({
      library: true,
      review: false,
      templates: false
    })
    expect(registryAccess({}, true).library).toBe(true)
  })
  it('opens templates for people who may create machines while the feature is on', () => {
    const creator = { 'virtual-machines:view': true, 'virtual-machines:create': true }
    expect(registryAccess(creator, false, true).templates).toBe(true)
    expect(registryAccess(creator, false, false).templates).toBe(false)
    expect(registryAccess({ 'virtual-machines:create': true }, false, true).templates).toBe(false)
    expect(resolveRegistryView({ library: true, review: false, templates: true }, 'templates')).toBe('templates')
    expect(resolveRegistryView({ library: false, review: false, templates: true }, undefined)).toBe('templates')
    expect(registryViews({ library: true, review: true, templates: true })).toEqual(['library', 'review', 'templates'])
  })
})
