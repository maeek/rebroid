'use client'

import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { Skeleton } from '@/components/ui/skeleton'
import { machineXmlFileName } from '@/shared/model/virtual-machines/machine-xml-file-name'
import { SettingsField, SettingsSection } from '@/shared/ui/settings/settings-layout'
import { MachineBackupsLoading, MachineBackupsSection } from '../storage/machine-backups-section'
import type { RawMachineXml } from '../../admin/raw-machine-model'
import type { VirtualMachineSummary } from '@/shared/contracts/virtual-machines'

/** The machine's definition to copy or download; `xml` is undefined until it is read. */
const DefinitionExport = ({ xml, name = '' }: { xml?: RawMachineXml; name?: string }) => {
  const t = useTranslations('virtualMachines.machine.recovery')
  return (
    <SettingsSection
      title={t('definition')}
      description={t('definitionHint')}
    >
      <SettingsField
        label={t('export')}
        description={t('exportHint')}
      >
        {xml === undefined ? <Skeleton className='h-9 w-44' /> : null}
        {xml && 'xml' in xml ? (
          <div className='flex gap-2'>
            <CopyButton value={xml.xml.xml} />
            <Button
              asChild
              variant='secondary'
            >
              <a
                download={machineXmlFileName(name)}
                href={'data:application/xml;charset=utf-8,' + encodeURIComponent(xml.xml.xml)}
              >
                {t('download')}
              </a>
            </Button>
          </div>
        ) : null}
        {xml && !('xml' in xml) ? <span className='text-foreground-muted'>{t('unavailable')}</span> : null}
      </SettingsField>
    </SettingsSection>
  )
}

/** The recovery section before the machine is known. It reads nothing. */
export const MachineRecoveryLoading = ({ backups }: { backups: boolean }) => (
  <div className='grid gap-6'>
    <DefinitionExport />
    {backups ? <MachineBackupsLoading /> : null}
  </div>
)

/** Recovery of one machine: a copy of its domain definition, and for administrators its backups. */
export const MachineRecoverySection = ({
  machine,
  xml,
  backups
}: {
  machine: Pick<VirtualMachineSummary, 'hostId' | 'uuid' | 'name' | 'state'>
  /** Undefined until it is read. */
  xml: RawMachineXml | undefined
  backups: boolean
}) => (
  <div className='grid gap-6'>
    <DefinitionExport
      xml={xml}
      name={machine.name}
    />
    {backups ? <MachineBackupsSection machine={machine} /> : null}
  </div>
)
