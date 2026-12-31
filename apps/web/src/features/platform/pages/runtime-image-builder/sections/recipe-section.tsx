import { useState } from 'react'
import { defaultAndroidVersion } from '@rebroid/core/android/redroid-runtime'
import { IconDeviceFloppy } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { MutationButton } from '@/components/ui/mutation-button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { PlatformResourceSection } from '@/shared/ui/platform/platform-resource-section'
import { RuntimeImagePicker } from '@/shared/ui/runtime-image/runtime-image-picker'
import type { BuilderValues } from '../model/builder-values'
import type { ContainerImageBuildRecipe, PlatformImage } from '@/shared/contracts/platform'

type RecipeSectionProps = {
  images: PlatformImage[] | undefined
  imagesFailed?: boolean
  isSavingRecipe: boolean
  recipes: ContainerImageBuildRecipe[]
  values: BuilderValues
  onApplyTemplate: (version: string) => void
  onPatchValues: (patch: Partial<BuilderValues>) => void
  onSaveRecipe: () => void
  onSelectRecipe: (id: string) => void
  disabled?: boolean
  loading?: boolean
}

const templateVersions = ['16', '15', '14', '13']

export const RecipeSection = ({
  images,
  imagesFailed = false,
  isSavingRecipe,
  recipes,
  values,
  onApplyTemplate,
  onPatchValues,
  onSaveRecipe,
  onSelectRecipe,
  disabled = false,
  loading = false
}: RecipeSectionProps) => {
  const t = useTranslations('platformImageBuilder.recipe')
  const [template, setTemplate] = useState<string>(defaultAndroidVersion)
  return (
    <PlatformResourceSection
      surface='plain'
      title={t('title')}
      description={t('description')}
      contentClassName='gap-6'
    >
      <FormField
        controlId='builder-template'
        label={t('template')}
        description={t('templateDescription')}
        layout='vertical'
      >
        <Select
          value={template}
          disabled={disabled || loading}
          onValueChange={setTemplate}
        >
          <SelectTrigger className='w-full'>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {templateVersions.map(version => (
              <SelectItem
                key={version}
                value={version}
              >
                {t('templateOption', { version })}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </FormField>
      <Button
        type='button'
        variant='secondary'
        className='self-start'
        disabled={disabled || loading}
        onClick={() => onApplyTemplate(template)}
      >
        {t('applyTemplate')}
      </Button>
      {recipes.length > 0 ? (
        <FormField
          controlId='builder-saved-recipe'
          label={t('savedRecipe')}
          description={t('savedRecipeDescription')}
          layout='vertical'
        >
          <Select
            disabled={disabled || loading}
            onValueChange={onSelectRecipe}
          >
            <SelectTrigger className='w-full'>
              <SelectValue placeholder={t('savedRecipePlaceholder')} />
            </SelectTrigger>
            <SelectContent>
              {recipes.map(recipe => (
                <SelectItem
                  key={recipe.id}
                  value={recipe.id}
                >
                  {recipe.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
      ) : null}
      <FormField
        controlId='builder-name'
        label={t('name')}
        description={t('nameDescription')}
        layout='vertical'
      >
        {loading ? (
          <Skeleton className='h-9 w-full' />
        ) : (
          <Input
            value={values.name}
            disabled={disabled}
            onChange={event => onPatchValues({ name: event.target.value })}
          />
        )}
      </FormField>
      <FormField
        controlId='builder-target-image'
        label={t('targetImage')}
        description={t('targetImageDescription')}
        layout='vertical'
      >
        {loading ? (
          <Skeleton className='h-9 w-full' />
        ) : (
          <Input
            value={values.targetImage}
            disabled={disabled}
            onChange={event => onPatchValues({ targetImage: event.target.value })}
          />
        )}
      </FormField>
      <FormField
        controlId='builder-base-image'
        label={t('baseImage')}
        description={t(imagesFailed ? 'baseImagesFailed' : 'baseImageDescription')}
        layout='vertical'
      >
        {loading || !images ? (
          <Skeleton className='h-9 w-full touch:h-11' />
        ) : (
          <RuntimeImagePicker
            images={images}
            value={values.baseImage}
            disabled={disabled}
            onChange={baseImage => onPatchValues({ baseImage })}
          />
        )}
      </FormField>
      <div className='grid gap-x-form-column gap-y-4 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2'>
        <FormField
          controlId='builder-android-version'
          label={t('androidVersion')}
          layout='vertical'
        >
          <Input
            disabled={disabled || loading}
            value={loading ? '' : values.androidVersion}
            onChange={event => onPatchValues({ androidVersion: event.target.value })}
          />
        </FormField>
        <FormField
          controlId='builder-architecture'
          label={t('architecture')}
          layout='vertical'
        >
          <Input
            disabled={disabled || loading}
            value={loading ? '' : values.architecture}
            onChange={event => onPatchValues({ architecture: event.target.value })}
          />
        </FormField>
      </div>
      <FormField
        controlId='builder-signature-spoofing'
        label={t('signatureSpoofing')}
        description={t('signatureSpoofingDescription')}
        layout='vertical'
      >
        <Select
          value={values.signatureSpoofing}
          disabled={disabled || loading}
          onValueChange={signatureSpoofing => onPatchValues({ signatureSpoofing })}
        >
          <SelectTrigger className='w-full'>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value='external_required'>{t('spoofing.external_required')}</SelectItem>
            <SelectItem value='present_unverified'>{t('spoofing.present_unverified')}</SelectItem>
            <SelectItem value='verified'>{t('spoofing.verified')}</SelectItem>
            <SelectItem value='not_applicable'>{t('spoofing.not_applicable')}</SelectItem>
          </SelectContent>
        </Select>
      </FormField>
      <MutationButton
        type='button'
        variant='secondary'
        className='self-start'
        disabled={disabled || loading}
        pending={isSavingRecipe}
        pendingLabel={t('saving')}
        onClick={onSaveRecipe}
      >
        <IconDeviceFloppy className='size-4' /> {t('save')}
      </MutationButton>
    </PlatformResourceSection>
  )
}
