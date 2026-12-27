'use client'

import { useId, useState } from 'react'
import { workspaceTemplateLimits } from '@rebroid/core/contracts/container-workspace-values'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { DialogHeader } from '@/components/ui/dialog'
import { FieldValidation } from '@/components/ui/field-validation'
import { Input } from '@/components/ui/input'
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogTitle
} from '@/components/ui/responsive-dialog'
import { SettingsBlock, SettingsField } from '@/shared/ui/settings/settings-layout'
import { WorkspaceIconTile } from '@/shared/ui/workspace-icon/workspace-icon'
import { ImageCatalogue } from '../create/image-catalogue'
import { useImageDescription } from '../use-image-description'
import { catalogueImage, imageIdText, type TemplateDraft } from './template-draft'
import type { EditorForm } from './editor-form'

/** An example, the same in every language. */
const exampleReference = 'ghcr.io/example/desktop:1.0'

/** The image of the template, with the catalogue to change it in a dialog. */
export const ImageField = ({
  form: { draft, catalog, errors, update },
  onChange
}: {
  form: EditorForm
  onChange: (image: TemplateDraft['image']) => void
}) => {
  const t = useTranslations('workspaceTemplates.editor')
  const descriptionOf = useImageDescription()
  const nameId = useId()
  const errorId = useId()
  const [choosing, setChoosing] = useState(false)
  const { image } = draft
  const own = image.source === 'own'
  const offered = catalogueImage(catalog, image)
  const name = own ? t('ownImage') : (offered?.name ?? imageIdText(image.id))
  const description = own ? undefined : offered?.description || offered?.registry || descriptionOf(image.id)
  const choose = (next: TemplateDraft['image']) => {
    onChange(next)
    setChoosing(false)
  }

  return (
    <>
      <SettingsBlock>
        <div className='flex min-w-0 items-center gap-3'>
          <WorkspaceIconTile
            imageId={own ? '' : image.id}
            name={own ? null : name}
          />
          <div className='grid min-w-0 flex-1'>
            <span
              id={nameId}
              className='truncate text-sm font-medium touch:text-base/6'
            >
              {name}
            </span>
            {description ? (
              <span className='truncate text-xs text-foreground-muted touch:text-sm/5'>{description}</span>
            ) : null}
          </div>
          <Button
            type='button'
            variant='secondary'
            size='sm'
            aria-describedby={errors.image && !own ? `${nameId} ${errorId}` : nameId}
            aria-invalid={errors.image && !own ? true : undefined}
            onClick={() => setChoosing(true)}
          >
            {t('change')}
          </Button>
        </div>
        {errors.image && !own ? (
          <FieldValidation
            id={errorId}
            error={errors.image}
          />
        ) : null}
      </SettingsBlock>
      {own ? (
        <SettingsField
          wide
          required
          field='image'
          label={t('reference')}
          description={t('referenceDescription')}
          error={errors.image}
        >
          <Input
            className='font-mono'
            value={image.reference}
            maxLength={workspaceTemplateLimits.imageReference}
            required
            autoCapitalize='none'
            autoComplete='off'
            spellCheck={false}
            placeholder={exampleReference}
            onChange={event => update({ image: { source: 'own', reference: event.target.value } })}
          />
        </SettingsField>
      ) : null}
      <ResponsiveDialog
        open={choosing}
        onOpenChange={setChoosing}
      >
        <ResponsiveDialogContent
          dialogClassName='max-h-[85dvh] overflow-y-auto sm:max-w-5xl'
          drawerClassName='max-h-[92dvh]'
        >
          <ResponsiveDialogBody>
            <DialogHeader>
              <ResponsiveDialogTitle className='pe-8'>{t('changeTitle')}</ResponsiveDialogTitle>
            </DialogHeader>
            <ImageCatalogue
              images={catalog.images}
              onChoose={({ id }) => choose({ source: 'catalogue', id })}
              onChooseOwn={() => choose(own ? image : { source: 'own', reference: '' })}
            />
          </ResponsiveDialogBody>
        </ResponsiveDialogContent>
      </ResponsiveDialog>
    </>
  )
}
