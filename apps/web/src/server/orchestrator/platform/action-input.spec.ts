import { expect, it } from 'vitest'
import { imageBuildInput, imageRecipeInput } from './action-input'

const recipe = {
  name: 'Overlay',
  targetImage: 'local/redroid-microg:14',
  baseImage: 'redroid/redroid:14.0.0-latest',
  runtimeKind: 'redroid',
  gmsMode: 'microg',
  signatureSpoofing: 'external_required',
  dockerfile: 'FROM redroid/redroid:14.0.0-latest'
}

it.each(['runtimeKind', 'gmsMode', 'signatureSpoofing'])('needs %s of an image to build', field => {
  const incomplete = { ...recipe, [field]: undefined }
  for (const schema of [imageRecipeInput, imageBuildInput]) {
    expect(schema.parse(recipe)).toEqual(recipe)
    expect(schema.safeParse(incomplete).success).toBe(false)
  }
})

it('takes the id of a recipe only to start a build, and no unknown field', () => {
  const build = { ...recipe, recipeId: '6c0f3cb4-3c43-4b4f-9a43-58e0ad7b4f10' }
  expect(imageBuildInput.parse(build)).toEqual(build)
  expect(imageRecipeInput.safeParse(build).success).toBe(false)
  expect(imageBuildInput.safeParse({ ...build, push: true }).success).toBe(false)
})
