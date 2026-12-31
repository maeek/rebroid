import { defaultAndroidVersion, redroidImageOf } from '@rebroid/core/android/redroid-runtime'
import type { ContainerImageBuildRecipe } from '@/shared/contracts/platform'
import type {
  RuntimeImageGmsMode,
  RuntimeImageKind,
  RuntimeImageSignatureSpoofing
} from '@rebroid/core/android/redroid-runtime'

export type BuilderValues = {
  name: string
  targetImage: string
  baseImage: string
  runtimeKind: RuntimeImageKind
  androidVersion: string
  architecture: string
  gmsMode: RuntimeImageGmsMode
  signatureSpoofing: RuntimeImageSignatureSpoofing
  dockerfile: string
}

const templateDockerfile = (baseImage: string) => `FROM ${baseImage}

# microG overlay expects a base image whose Android framework already supports signature spoofing.
USER root
COPY apks/GmsCore.apk /system/priv-app/GmsCore/GmsCore.apk
COPY permissions/privapp-permissions-microg.xml /system/etc/permissions/privapp-permissions-microg.xml
RUN chmod 0644 /system/priv-app/GmsCore/GmsCore.apk \\
    /system/etc/permissions/privapp-permissions-microg.xml
`

/** What the starter template sets for an Android version. */
export const templateValues = (androidVersion: string): Omit<BuilderValues, 'architecture'> => {
  const baseImage = redroidImageOf(androidVersion)
  return {
    name: `Redroid ${androidVersion} microG overlay`,
    targetImage: `local/redroid-microg:${androidVersion}`,
    baseImage,
    runtimeKind: 'redroid',
    androidVersion,
    gmsMode: 'microg',
    signatureSpoofing: 'external_required',
    dockerfile: templateDockerfile(baseImage)
  }
}

export const defaultBuilderValues: BuilderValues = {
  ...templateValues(defaultAndroidVersion),
  architecture: 'amd64'
}

export const contextIdsFromRecipe = (recipe: ContainerImageBuildRecipe) => {
  try {
    const parsed = JSON.parse(recipe.contextFileIdsJson) as unknown
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : []
  } catch {
    return []
  }
}

export const recipeToValues = (recipe: ContainerImageBuildRecipe): BuilderValues => ({
  name: recipe.name,
  targetImage: recipe.targetImage,
  baseImage: recipe.baseImage,
  runtimeKind: recipe.runtimeKind,
  androidVersion: recipe.androidVersion ?? '',
  architecture: recipe.architecture ?? '',
  gmsMode: recipe.gmsMode,
  signatureSpoofing: recipe.signatureSpoofing,
  dockerfile: recipe.dockerfile
})
