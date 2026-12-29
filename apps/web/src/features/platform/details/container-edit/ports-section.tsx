'use client'

import { portProtocols } from '@rebroid/core/contracts/docker-values'
import { IconPlus } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { EditableCell, EditableRow, EditableRows, RemoveRowButton } from '@/shared/ui/settings/editable-rows'
import { SettingsBlock, SettingsSection } from '@/shared/ui/settings/settings-layout'
import { newPort, type PortDraft } from './container-draft'
import { choicesWith, patchRow, withoutRow, type ContainerForm } from './container-form'
import { KeptAsTheyAre } from './kept-as-they-are'
import { useProblemText } from './use-setting-names'

const addressMaxLength = 45

const PortRow = ({ port, number, form }: { port: PortDraft; number: number; form: ContainerForm }) => {
  const t = useTranslations('platformContainerEdit')
  const problemText = useProblemText()
  const { draft, problems, update } = form
  const setPort = (patch: Partial<PortDraft>) => update({ ports: patchRow(draft.ports, port.id, patch) })
  const cell = (field: 'hostIp' | 'hostPort' | 'containerPort', placeholder?: string) => {
    const problem = problems[`${port.id}.${field}`]
    const label = t(`ports.${field}`)
    return (
      <EditableCell
        label={label}
        error={problemText(problem)}
      >
        <Input
          className='font-mono placeholder:font-sans'
          aria-label={t('ports.numbered', { label, number })}
          aria-invalid={problem ? true : undefined}
          autoComplete='off'
          inputMode={field === 'hostIp' ? undefined : 'numeric'}
          maxLength={field === 'hostIp' ? addressMaxLength : 5}
          placeholder={placeholder}
          value={port[field]}
          onChange={event => setPort({ [field]: event.target.value })}
        />
      </EditableCell>
    )
  }
  return (
    <EditableRow>
      {cell('hostIp', t('ports.everyAddress'))}
      {cell('hostPort', t('ports.freePort'))}
      {cell('containerPort')}
      <EditableCell
        label={t('ports.protocol')}
        className='@min-[40rem]/settings-panel:max-w-32'
      >
        <Select
          value={port.protocol}
          onValueChange={protocol => setPort({ protocol })}
        >
          <SelectTrigger
            className='w-full'
            aria-label={t('ports.numbered', { label: t('ports.protocol'), number })}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {choicesWith(portProtocols, port.protocol).map(protocol => (
              <SelectItem
                key={protocol}
                value={protocol}
              >
                {protocol.toUpperCase()}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </EditableCell>
      <RemoveRowButton
        label={t('ports.remove', { number })}
        onClick={() => update({ ports: withoutRow(draft.ports, port.id) })}
      />
    </EditableRow>
  )
}

export const PortsSection = ({ form }: { form: ContainerForm }) => {
  const t = useTranslations('platformContainerEdit.ports')
  const { values, draft, update, nextId } = form
  if (values.portsRefusal !== null)
    return (
      <SettingsSection title={t('title')}>
        <SettingsBlock className='text-sm text-foreground-muted'>{values.portsRefusal}</SettingsBlock>
      </SettingsSection>
    )
  return (
    <SettingsSection
      title={t('title')}
      actions={
        <Button
          type='button'
          variant='secondary'
          size='sm'
          onClick={() => update({ ports: [...draft.ports, newPort(nextId())] })}
        >
          <IconPlus aria-hidden />
          {t('add')}
        </Button>
      }
    >
      <SettingsBlock>
        {draft.ports.length > 0 ? (
          <EditableRows
            empty={t('none')}
            columns={[
              { label: t('hostIp') },
              { label: t('hostPort') },
              { label: t('containerPort') },
              { label: t('protocol'), className: 'max-w-32' }
            ]}
          >
            {draft.ports.map((port, index) => (
              <PortRow
                key={port.id}
                port={port}
                number={index + 1}
                form={form}
              />
            ))}
          </EditableRows>
        ) : (
          <p className='text-sm text-foreground-muted'>{t('none')}</p>
        )}
      </SettingsBlock>
      {values.keptPorts.length > 0 ? (
        <KeptAsTheyAre
          label={t('kept')}
          items={values.keptPorts}
        />
      ) : null}
      {values.publishesAllPorts ? (
        <SettingsBlock className='text-sm text-foreground-muted'>{t('publishesAll')}</SettingsBlock>
      ) : null}
    </SettingsSection>
  )
}
