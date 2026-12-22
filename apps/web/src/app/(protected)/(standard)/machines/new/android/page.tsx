import { Suspense } from 'react'
import { redirect } from 'next/navigation'
import { CreateAppPageLoading } from '@/features/applications/create/create-app-page-loading'
import { CreateAppPageEntry } from '@/features/applications/pages/create-app/page-entry'
import { loadAddableKinds } from '@/server/orchestrator/addable-kinds'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { firstSearchParamValue } from '@/shared/model/search-params'
import { pageMetadata } from '@/shared/navigation/page-metadata'
import { pagePath } from '@/shared/navigation/path'

export const generateMetadata = pageMetadata('/machines/new/android')

export default async function AddDevicePage({
  searchParams
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const [params, kinds] = await Promise.all([searchParams, getCurrentUserContext().then(loadAddableKinds)])
  if (!kinds.includes('android')) redirect(pagePath('/machines'))
  return (
    <Suspense fallback={<CreateAppPageLoading />}>
      <CreateAppPageEntry
        initialImage={firstSearchParamValue(params.image)}
        uploadedApkId={firstSearchParamValue(params.apk)}
        importKey={firstSearchParamValue(params.import)}
      />
    </Suspense>
  )
}
