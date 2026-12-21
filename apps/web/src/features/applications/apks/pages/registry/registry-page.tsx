import type { ReactNode } from 'react'
import { redirect } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { hasPermission } from '@/shared/permissions/permissions'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { OperatorApksLoading } from '../catalog/operator-loading'
import { OperatorApksPage } from '../catalog/operator-page'
import { ApkLibraryPageEntry } from '../library/page-entry'
import { hasRegistryAccess, registryAccess, registryApkList, type RegistryAccess } from './registry-access'

/** What the account may see in the registry; people with none of it go back to their machines. */
export async function readRegistryAccess() {
  const { permissions, isPlatformAdmin } = await getCurrentUserContext()
  const flags = await loadFeatureFlags()
  const access = registryAccess(
    permissions,
    isPlatformAdmin,
    Boolean(flags && isFeatureEffective(flags, 'feature.virtual-machines'))
  )
  if (!hasRegistryAccess(access)) redirect('/machines')
  return access
}

const RegistryApks = async ({ access }: { access: RegistryAccess }) => {
  const list = registryApkList(access)
  if (list === 'library') return <OperatorApksPage />
  if (list !== 'review') return null
  const { permissions, isPlatformAdmin } = await getCurrentUserContext()
  const canUpload = hasPermission(permissions, 'applications:upload-apk')
  return (
    <ApkLibraryPageEntry
      canUpload={canUpload}
      canPublish={canUpload && isPlatformAdmin}
    />
  )
}

const RegistryPageFrame = ({
  title,
  description,
  children
}: {
  title: string
  description: string
  children: ReactNode
}) => (
  <StandardPage className='gap-2'>
    <PageHeader
      title={title}
      description={description}
    />
    <PageContent className='gap-10'>{children}</PageContent>
  </StandardPage>
)

/**
 * One page for everything people can start machines from: the machine templates first, then the APKs. Reviewers act
 * on APKs from the same list. The route composes the templates, which belong to the virtual machine feature.
 */
export async function RegistryPage({ access, templates }: { access: RegistryAccess; templates: ReactNode }) {
  const t = await getTranslations('applications.apks.registry')
  return (
    <RegistryPageFrame
      title={t('title')}
      description={t('description')}
    >
      {templates}
      <RegistryApks access={access} />
    </RegistryPageFrame>
  )
}

/** Holds the registry's place while it loads: the header and the list of APKs. */
export async function RegistryPageLoading() {
  const t = await getTranslations('applications.apks.registry')
  return (
    <RegistryPageFrame
      title={t('title')}
      description={t('description')}
    >
      <OperatorApksLoading />
    </RegistryPageFrame>
  )
}
