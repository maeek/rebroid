import {
  androidCgroupnsModes,
  androidContainerProfiles,
  androidRenderingModes,
  isDrmRenderDevice,
  type AndroidContainerSecuritySettings,
  type AndroidRenderingSettings
} from '@rebroid/core/android/redroid-runtime'
import { z } from 'zod'

const renderDeviceError = 'Enter a DRM render device such as /dev/dri/renderD128.'

export const androidRenderingSettingsSchema = z
  .strictObject({
    mode: z.enum(androidRenderingModes),
    renderDevice: z.string().nullable()
  })
  .refine(
    ({ mode, renderDevice }) => (mode === 'software' && renderDevice === null) || isDrmRenderDevice(renderDevice),
    { path: ['renderDevice'], message: renderDeviceError }
  ) satisfies z.ZodType<AndroidRenderingSettings>

export const androidContainerSecuritySettingsSchema = z.strictObject({
  profile: z.enum(androidContainerProfiles),
  cgroupnsMode: z.enum(androidCgroupnsModes)
}) satisfies z.ZodType<AndroidContainerSecuritySettings>
