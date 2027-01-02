'use client'

import { useMemo, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { useShellUser } from '@/shared/model/shell-user-context'
import { pagePath } from '@/shared/navigation/path'
import { ActionsWait } from '@/shared/ui/actions-wait'
import { PageLoadFailure } from '@/shared/ui/page/page-load-failure'
import { VmInventoryPage } from '../grid/vm-inventory-page'
import { NewTemplateButton } from './new-template-button'
import { TemplatesGrid } from './templates-grid'
import { useMachineTemplates, type MachineTemplatesRead } from './use-machine-templates'

const RegistryTemplatesFrame = ({ children }: { children: ReactNode }) => {
  const t = useTranslations('virtualMachines.templates')
  const administrator = useShellUser()?.isPlatformAdmin ?? false
  return (
    <VmInventoryPage
      page='/registry/templates'
      description={t('browseDescription')}
      refresh={false}
      actions={administrator ? <NewTemplateButton /> : undefined}
    >
      {children}
    </VmInventoryPage>
  )
}

/** An administrator reads what to do about it, and everyone else whom to ask. */
const useEmptyState = (hidden: boolean) => {
  const t = useTranslations('virtualMachines')
  const administrator = useShellUser()?.isPlatformAdmin ?? false
  if (!administrator) return { title: t('templates.browseEmpty'), description: t('templates.browseEmptyDescription') }
  if (!hidden) return { title: t('templates.empty'), description: t('templates.emptyDescription') }
  return {
    title: t('templates.browseEmpty'),
    description: t('templates.browseAllHidden'),
    actions: [{ label: t('newMachine.manageTemplates'), href: pagePath('/admin/virtual-machines/templates') }]
  }
}

/** The registry's machine templates: what the account may create, to browse and create from. */
export const RegistryTemplatesPage = ({
  source,
  mayStart
}: {
  /** Without it the page is loading, with the templates this browser saw last. */
  source?: MachineTemplatesRead
  mayStart: boolean
}) => {
  const t = useTranslations('virtualMachines.templates')
  const { templates: read, outdated, failure } = useMachineTemplates(source)
  // Hidden templates stay out of the registry, administrators included: it lists what people can use.
  const templates = useMemo(() => read?.filter(template => template.enabled) ?? [], [read])
  const emptyState = useEmptyState(Boolean(read?.length))
  return (
    <RegistryTemplatesFrame>
      {failure ? (
        <PageLoadFailure
          title={t('loadFailureTitle')}
          failure={failure}
        />
      ) : (
        <ActionsWait waiting={outdated}>
          <TemplatesGrid
            mode='browse'
            mayStart={mayStart}
            emptyState={emptyState}
            templates={templates}
            loading={!read}
          />
        </ActionsWait>
      )}
    </RegistryTemplatesFrame>
  )
}

export const RegistryTemplatesLoading = () => <RegistryTemplatesPage mayStart={false} />
