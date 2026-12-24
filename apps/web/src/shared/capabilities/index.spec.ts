import { featureFlagKeys, usageSetupOptionIds } from '@rebroid/core/capabilities/index'
import { expect, it } from 'vitest'
import { machineKinds } from '@/shared/model/machines/machine-kinds'
import { featurePresentations, setupPresentations } from './index'

it('presents every feature and setup option', () => {
  expect(Object.keys(featurePresentations).toSorted()).toEqual(featureFlagKeys.toSorted())
  expect(Object.keys(setupPresentations).toSorted()).toEqual(usageSetupOptionIds.toSorted())
})

it('gives no two features, and no two kinds of machine, the same place', () => {
  for (const presentations of [featurePresentations, machineKinds]) {
    const orders = Object.values(presentations).map(({ order }) => order)
    expect(orders).toEqual([...new Set(orders)])
  }
})
