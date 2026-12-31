import { describe, expect, it } from 'vitest'
import { buildValidation } from './build-validation'
import { defaultBuilderValues } from './builder-values'

describe('build validation', () => {
  it('continues to require the image and a Dockerfile FROM instruction', () => {
    const result = buildValidation(
      { ...defaultBuilderValues, gmsMode: 'none', targetImage: ' ', baseImage: '', dockerfile: '' },
      [],
      []
    )
    expect(result.errors).toEqual([{ code: 'targetRequired' }, { code: 'baseRequired' }, { code: 'fromRequired' }])
  })
})
