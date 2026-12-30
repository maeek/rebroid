'use client'

import { useMemo, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { ActionsWait } from '@/shared/ui/actions-wait'
import { PageLoadFailure } from '@/shared/ui/page/page-load-failure'
import { VmInventoryPage } from '../grid/vm-inventory-page'
import { TemplatesGrid } from './templates-grid'
import { useMachineTemplates, type MachineTemplatesRead } from './use-machine-templates'

const RegistryTemplatesFrame = ({ children }: { children: ReactNode }) => {
  const t = useTranslations('virtualMachines.templates')
  return (
    <VmInventoryPage
      page='/registry/templates'
      description={t('browseDescription')}
      refresh={false}
    >
      {children}
    </VmInventoryPage>
  )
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
            templates={templates}
            loading={!read}
          />
        </ActionsWait>
      )}
    </RegistryTemplatesFrame>
  )
}

export const RegistryTemplatesLoading = () => <RegistryTemplatesPage mayStart={false} />
