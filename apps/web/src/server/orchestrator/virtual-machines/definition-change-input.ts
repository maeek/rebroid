import { z } from 'zod'
import { deviceKinds } from '@/shared/model/virtual-machines/device-kinds'

const definitionFields = z.record(
  z.string().max(40),
  z.union([z.string().max(4096), z.number(), z.boolean(), z.null()])
)

/** A requested definition change, as the save action and the preview route accept it. */
export const definitionChangeSchema = z.strictObject({
  domainXml: z.string().max(1048576).optional(),
  tuning: z.record(z.string().max(40), z.string().max(16384)).optional(),
  expectedRevision: z.string().regex(/^[0-9a-f]{64}$/),
  resources: z.strictObject({ vcpus: z.number().int(), memoryMiB: z.number().int() }).optional(),
  devices: z
    .array(
      z.strictObject({
        op: z.enum(['add', 'update', 'remove']),
        id: z.string().max(100).optional(),
        kind: z.enum(deviceKinds).optional(),
        fields: definitionFields.optional(),
        xml: z.string().max(16384).optional()
      })
    )
    .max(64)
})
