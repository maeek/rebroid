'use client'

import { useTranslations } from 'next-intl'
import { TemplatesGrid } from './templates-grid'
import { useMachineTemplates } from './use-machine-templates'
import type { VirtualMachineTemplateList } from '@/shared/contracts/virtual-machines'

/** The registry's machine templates: what the account may create, to browse and create from. */
export const RegistryTemplatesSection = ({ initial }: { initial: VirtualMachineTemplateList }) => {
  const t = useTranslations('applications.apks.registry.sections')
  const query = useMachineTemplates(initial)
  // Hidden templates stay out of the registry, administrators included: it lists what people can use.
  const templates = (query.data?.templates ?? []).filter(template => template.enabled)
  return (
    <TemplatesGrid
      mode='browse'
      templates={templates}
      sectionTitle={t('templates')}
    />
  )
}
