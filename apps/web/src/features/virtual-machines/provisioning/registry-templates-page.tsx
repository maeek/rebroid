'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { VmInventoryPage } from '../grid/vm-inventory-page'
import { TemplatesGrid } from './templates-grid'
import { useMachineTemplates } from './use-machine-templates'
import type { VirtualMachineTemplateList } from '@/shared/contracts/virtual-machines'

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
  initial,
  mayStart
}: {
  initial: VirtualMachineTemplateList
  mayStart: boolean
}) => {
  const query = useMachineTemplates(initial)
  // Hidden templates stay out of the registry, administrators included: it lists what people can use.
  const templates = (query.data?.templates ?? []).filter(template => template.enabled)
  return (
    <RegistryTemplatesFrame>
      <TemplatesGrid
        mode='browse'
        mayStart={mayStart}
        templates={templates}
      />
    </RegistryTemplatesFrame>
  )
}

export const RegistryTemplatesLoading = () => (
  <RegistryTemplatesFrame>
    <TemplatesGrid
      mode='browse'
      templates={[]}
      loading
    />
  </RegistryTemplatesFrame>
)
