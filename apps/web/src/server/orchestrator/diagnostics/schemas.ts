import { displaySessionSchema } from '@rebroid/core/contracts/diagnostics'
import { externalAdminSessionSchema } from '@rebroid/core/contracts/external-devices'

/** A display session of a managed device, or of an external one, which also names its device. */
export const displaySidecarSessionSchema = displaySessionSchema.extend(
  externalAdminSessionSchema.pick({ provider: true, deviceName: true }).partial().shape
)
