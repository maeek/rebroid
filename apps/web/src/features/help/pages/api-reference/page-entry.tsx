import { getCurrentUser } from '@/server/auth/authorization'
import { ApiReferenceFrame } from './page-frame'
import { ApiPlayground } from './playground'

export default async function ApiReferencePage() {
  await getCurrentUser()
  return (
    <ApiReferenceFrame>
      <ApiPlayground />
    </ApiReferenceFrame>
  )
}
