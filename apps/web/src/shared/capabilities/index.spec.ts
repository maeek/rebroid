import { featureFlagKeys, usageSetupOptionIds } from '@rebroid/core/capabilities/index'
import { expect, it } from 'vitest'
import { featurePresentations, setupPresentations } from './index'

it('presents every feature and setup option', () => {
  expect(Object.keys(featurePresentations).toSorted()).toEqual(featureFlagKeys.toSorted())
  expect(Object.keys(setupPresentations).toSorted()).toEqual(usageSetupOptionIds.toSorted())
})
