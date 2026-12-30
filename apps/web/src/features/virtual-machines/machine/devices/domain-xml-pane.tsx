import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { XmlEditor } from '@/shared/ui/xml-editor'
import type { DomainXml } from './use-domain-xml'

/** The whole domain XML of a machine in place of the detail of one device. */
export const DomainXmlPane = ({
  domain,
  disabled,
  browse,
  children
}: {
  domain: DomainXml
  disabled: boolean
  /** Opens the list of sections where it does not fit beside the text. */
  browse: ReactNode
  children: ReactNode
}) => {
  const t = useTranslations('virtualMachines.machine.devices')
  const e = useTranslations('virtualMachines.machine.devices.editor')
  return (
    <div
      data-machine-device-detail
      className='flex min-h-0 min-w-0 flex-1 flex-col gap-3 @min-[640px]:lg:pb-2'
    >
      <div className='flex shrink-0 items-center justify-between gap-3'>
        <div className='grid gap-1'>
          <h2 className='text-xl font-medium'>{e('domainXml')}</h2>
          <p className='text-xs text-foreground-muted'>{e('domainXmlHint')}</p>
        </div>
        {browse}
      </div>
      <XmlEditor
        value={domain.text}
        highlight={domain.highlight}
        label={e('domainXml')}
        onChange={disabled ? undefined : domain.setText}
        onCursorOffsetChange={domain.selectAtCursor}
        className='@min-[640px]:lg:h-auto @min-[640px]:lg:min-h-0 @min-[640px]:lg:flex-1'
      />
      {domain.problem ? (
        <p
          role='alert'
          className='text-danger text-sm'
        >
          {t(`errors.${domain.problem}`)}
        </p>
      ) : null}
      {children}
    </div>
  )
}
