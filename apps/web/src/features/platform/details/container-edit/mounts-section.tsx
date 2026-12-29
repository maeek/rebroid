'use client'

import { containerMountTypes } from '@rebroid/core/contracts/docker-values'
import { IconPlus } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { EditableCell, EditableRow, EditableRows, RemoveRowButton } from '@/shared/ui/settings/editable-rows'
import { SettingsBlock, SettingsSection } from '@/shared/ui/settings/settings-layout'
import { cleanTarget, newMount, type MountDraft } from './container-draft'
import { choicesWith, patchRow, withoutRow, type ContainerForm } from './container-form'
import { KeptAsTheyAre } from './kept-as-they-are'
import { useMountTypeName } from './use-setting-names'

/** Paths, the same in every language. */
const examplePath = { host: '/srv/data', container: '/data' }
const pathMaxLength = 4_096

const MountRow = ({ mount, number, form }: { mount: MountDraft; number: number; form: ContainerForm }) => {
  const t = useTranslations('platformContainerEdit')
  const typeName = useMountTypeName()
  const { values, draft, problems, update } = form
  const { id, type, source, target, readOnly, saved } = mount
  const setMount = (patch: Partial<MountDraft>) => update({ mounts: patchRow(draft.mounts, id, patch) })
  // The image wants something here: it can be another volume, but not nothing.
  const wanted =
    saved !== null && values.image.volumes.some(volume => cleanTarget(volume) === cleanTarget(saved.target))
  const sourceProblem = problems[`${id}.source`]
  const targetProblem = problems[`${id}.target`]
  const numbered = (field: 'type' | 'source' | 'target' | 'readOnly') =>
    t('mounts.numbered', { label: t(`mounts.${field}`), number })
  const sourcePlaceholder = () => {
    if (type === 'tmpfs') return t('mounts.inMemory')
    return type === 'volume' ? t('mounts.volumeName') : examplePath.host
  }
  return (
    <EditableRow>
      <EditableCell
        label={t('mounts.type')}
        className='@min-[40rem]/settings-panel:max-w-40'
      >
        <Select
          value={type}
          onValueChange={next => setMount({ type: next })}
        >
          <SelectTrigger
            className='w-full'
            aria-label={numbered('type')}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {choicesWith(containerMountTypes, type).map(choice => (
              <SelectItem
                key={choice}
                value={choice}
              >
                {typeName(choice)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </EditableCell>
      <EditableCell
        label={t('mounts.source')}
        error={sourceProblem ? t(`problems.${sourceProblem}`) : undefined}
      >
        <Input
          className='font-mono placeholder:font-sans'
          aria-label={numbered('source')}
          aria-invalid={sourceProblem ? true : undefined}
          autoCapitalize='none'
          autoComplete='off'
          spellCheck={false}
          maxLength={pathMaxLength}
          disabled={type === 'tmpfs'}
          placeholder={sourcePlaceholder()}
          value={type === 'tmpfs' ? '' : source}
          onChange={event => setMount({ source: event.target.value })}
        />
      </EditableCell>
      <EditableCell
        label={t('mounts.target')}
        error={targetProblem ? t(`problems.${targetProblem}`) : undefined}
      >
        <Input
          className='font-mono'
          aria-label={numbered('target')}
          aria-invalid={targetProblem ? true : undefined}
          autoCapitalize='none'
          autoComplete='off'
          spellCheck={false}
          maxLength={pathMaxLength}
          readOnly={wanted}
          placeholder={examplePath.container}
          value={target}
          onChange={event => setMount({ target: event.target.value })}
        />
        {wanted ? <span className='text-xs text-foreground-muted'>{t('mounts.ofImage')}</span> : null}
      </EditableCell>
      <EditableCell
        label={t('mounts.readOnly')}
        className='@min-[40rem]/settings-panel:max-w-24 @min-[40rem]/settings-panel:pt-1.5'
      >
        <Switch
          aria-label={numbered('readOnly')}
          checked={readOnly}
          onCheckedChange={next => setMount({ readOnly: next })}
        />
      </EditableCell>
      {wanted ? (
        <span
          aria-hidden
          className='w-9 shrink-0'
        />
      ) : (
        <RemoveRowButton
          label={t('mounts.remove', { number })}
          onClick={() => update({ mounts: withoutRow(draft.mounts, id) })}
        />
      )}
    </EditableRow>
  )
}

export const MountsSection = ({ form }: { form: ContainerForm }) => {
  const t = useTranslations('platformContainerEdit.mounts')
  const { values, draft, update, nextId } = form
  if (values.mountsRefusal !== null)
    return (
      <SettingsSection title={t('title')}>
        <SettingsBlock className='text-sm text-foreground-muted'>{values.mountsRefusal}</SettingsBlock>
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
          onClick={() => update({ mounts: [...draft.mounts, newMount(nextId())] })}
        >
          <IconPlus aria-hidden />
          {t('add')}
        </Button>
      }
    >
      <SettingsBlock>
        {draft.mounts.length > 0 ? (
          <EditableRows
            empty={t('none')}
            columns={[
              { label: t('type'), className: 'max-w-40' },
              { label: t('source') },
              { label: t('target') },
              { label: t('readOnly'), className: 'max-w-24' }
            ]}
          >
            {draft.mounts.map((mount, index) => (
              <MountRow
                key={mount.id}
                mount={mount}
                number={index + 1}
                form={form}
              />
            ))}
          </EditableRows>
        ) : (
          <p className='text-sm text-foreground-muted'>{t('none')}</p>
        )}
      </SettingsBlock>
      {values.keptMounts.length > 0 ? (
        <KeptAsTheyAre
          label={t('kept')}
          items={values.keptMounts}
        />
      ) : null}
    </SettingsSection>
  )
}
