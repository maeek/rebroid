import { z } from 'zod'
import { serializeDeviceDefinition } from '@/features/applications/definition/device-definition'
import { attachmentDisposition } from '@/server/http/file-download'
import { runResponseRouteHandler } from '@/server/http/route-handler'
import { parseRouteInput } from '@/server/http/route-input'
import { getSanitizedAccessibleApplication } from '@/server/orchestrator/applications/actions/common/action-helpers'
import { orchestratorApkUploadsClient } from '@/server/orchestrator/applications/apk-client'
import type { AndroidApplication } from '@/shared/contracts/application'

const fileExtension = '.rebroid.yaml'

// The stored APK record holds the hash. A removed or blocked APK exports without one.
const readApkSha256 = async ({ apk, ownerUserId }: AndroidApplication) => {
  if (!apk.uploadedApkId || !ownerUserId) return null
  const upload = await orchestratorApkUploadsClient.findUploadedApk(apk.uploadedApkId, ownerUserId)
  return upload?.sha256 ?? null
}

/** Downloads a device's stored configuration as a definition file. Reads only; never touches the runtime. */
export const GET = (_request: Request, context: { params: Promise<{ id: string }> }) =>
  runResponseRouteHandler(async () => {
    const id = parseRouteInput(z.uuid(), (await context.params).id, 'Invalid device.')
    const device = await getSanitizedAccessibleApplication(id, 'api')
    return new Response(serializeDeviceDefinition(device, await readApkSha256(device)), {
      headers: {
        'cache-control': 'private, no-store',
        'content-disposition': attachmentDisposition(`${device.name}${fileExtension}`, `device${fileExtension}`),
        'content-type': 'application/yaml; charset=utf-8'
      }
    })
  })
