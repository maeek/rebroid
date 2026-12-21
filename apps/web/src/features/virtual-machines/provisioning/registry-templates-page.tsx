'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { TemplatesGrid } from './templates-grid'
import { useMachineTemplates } from './use-machine-templates'
import type { VirtualMachineTemplateList } from '@/shared/contracts/virtual-machines'

/** Registry → VM templates: the machines the account may create, to browse and create from. */
export const RegistryTemplatesPage = ({
  initial,
  views
}: {
  initial: VirtualMachineTemplateList
  /** The registry's section switcher, when the account can open more than one section. */
  views?: ReactNode
}) => {
  const t = useTranslations('virtualMachines.templates.browse')
  const tRegistry = useTranslations('applications.apks.registry')
  const query = useMachineTemplates(initial)
  // Hidden templates stay out of the registry, administrators included: it lists what people can use.
  const templates = (query.data?.templates ?? []).filter(template => template.enabled)
  return (
    <TemplatesGrid
      mode='browse'
      templates={templates}
      renderPage={(toolbar, content) => (
        <StandardPage
          gridToolbar
          className='gap-2'
        >
          <PageHeader
            title={tRegistry('title')}
            description={t('description')}
            meta={views}
            breadcrumbTools={toolbar}
          />
          <PageContent>{content}</PageContent>
        </StandardPage>
      )}
    />
  )
}
