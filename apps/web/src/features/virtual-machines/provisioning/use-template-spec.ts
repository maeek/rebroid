import { useLocale, useTranslations } from 'next-intl'
import { formatMemorySize } from '@/lib/format-bytes'
import { useMemoryText } from './recipe-form'
import type { VirtualMachineTemplate } from '@/shared/contracts/virtual-machines'

/** One line about a template's hardware: "2 vCPUs · 4 GiB · 25 GiB disk". */
export const useTemplateSpec = () => {
  const t = useTranslations('virtualMachines')
  const memoryText = useMemoryText()
  const locale = useLocale()
  return (template: VirtualMachineTemplate) => {
    const { summary } = template
    const parts = [t('provisioning.size.spec', { vcpus: summary.vcpus, memory: memoryText(summary.memoryMib) })]
    if (summary.diskSource === 'new' && summary.diskBytes) {
      parts.push(t('templates.summary.disk.new', { size: formatMemorySize(summary.diskBytes, locale) }))
    } else if (summary.diskSource === 'clone' || summary.diskSource === 'existing') {
      parts.push(t(`templates.summary.disk.${summary.diskSource}`))
    } else parts.push(t('templates.summary.disk.none'))
    return parts.join(' · ')
  }
}
