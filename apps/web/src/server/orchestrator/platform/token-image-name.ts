import 'server-only'
import { currentOperationActor } from '@/server/auth/operation-actor'
import { PublicActionError } from '@/server/errors/public-action-error'

const rebroidServiceImage =
  /(^|\/)rebroid\/(app|display-sidecar|ocr-sidecar|egress-adapter|gapps-patcher|host-agent)(:|@|$)/i

/** An API token never gives another image the name of one of Rebroid's own services, which would start from it. */
export const assertImageNameForToken = (image: string | undefined) => {
  if (image && currentOperationActor() && rebroidServiceImage.test(image))
    throw new PublicActionError('This is an image of Rebroid itself, so an API token cannot replace it.', {
      code: 'conflict',
      status: 409
    })
}
