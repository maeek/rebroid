'use client'

import { IconHammer } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { MutationButton } from '@/components/ui/mutation-button'
import { useStreamed } from '@/hooks/use-streamed'
import { PageBarAction } from '@/shared/ui/page/page-action-bar'
import { PlatformResourceSection } from '@/shared/ui/platform/platform-resource-section'
import { DockerfileMonacoEditor } from './dockerfile-monaco-editor'
import { useRuntimeImageBuilderController } from './hooks/use-runtime-image-builder-controller'
import { BuildSection } from './sections/build-section'
import { ContextSection } from './sections/context-section'
import { RecipeSection } from './sections/recipe-section'
import { ValidationSection } from './sections/validation-section'
import { ImageBuilderColumns, ImageBuilderLayout } from './ui/image-builder-layout'
import type {
  ContainerImageBuildContextFile,
  ContainerImageBuildJob,
  ContainerImageBuildRecipe,
  PlatformImage
} from '@/shared/contracts/platform'
import type { PageRead, Streamed } from '@/shared/model/streamed'

type BuilderInput = {
  contextFiles: ContainerImageBuildContextFile[]
  images: Streamed<PageRead<PlatformImage[]>>
  initialJob: ContainerImageBuildJob | null
  recipes: ContainerImageBuildRecipe[]
}
export const CustomBuilderContent = ({
  builder,
  imagesFailed = false,
  loading = false
}: {
  builder: ReturnType<typeof useRuntimeImageBuilderController>
  imagesFailed?: boolean
  loading?: boolean
}) => {
  const t = useTranslations('platformImageBuilder')
  const disabled = loading || builder.isStarting || builder.isActiveJobRunning
  return (
    <ImageBuilderLayout
      mode='custom'
      actions={
        <PageBarAction
          place='heading'
          icon={IconHammer}
          label={t('actions.buildImage')}
          accent
          pending={builder.isStarting || builder.isActiveJobRunning}
          disabled={loading || !builder.canStart}
          onClick={() => void builder.startBuild()}
        >
          <MutationButton
            type='button'
            pending={builder.isStarting || builder.isActiveJobRunning}
            pendingLabel={builder.isActiveJobRunning ? t('actions.buildInProgress') : builder.startingLabel}
            disabled={loading || !builder.canStart}
            onClick={() => void builder.startBuild()}
          >
            <IconHammer className='size-4' />
            {t('actions.buildImage')}
          </MutationButton>
        </PageBarAction>
      }
    >
      <ImageBuilderColumns
        custom
        configuration={
          <>
            <RecipeSection
              {...builder.recipeSectionProps}
              imagesFailed={imagesFailed}
              disabled={disabled}
              loading={loading}
            />
            <ContextSection
              {...builder.contextSectionProps}
              disabled={disabled}
              loading={loading}
            />
          </>
        }
        workspace={
          <>
            <PlatformResourceSection
              surface='plain'
              title={t('dockerfile.title')}
              description={t('dockerfile.description')}
            >
              <DockerfileMonacoEditor
                value={builder.dockerfile}
                onChange={builder.onDockerfileChange}
                disabled={disabled}
                loading={loading}
              />
            </PlatformResourceSection>
            <ValidationSection
              validation={builder.validation}
              loading={loading}
            />
            <BuildSection
              {...builder.buildSectionProps}
              loading={loading}
            />
          </>
        }
      />
    </ImageBuilderLayout>
  )
}

const noImages: PlatformImage[] = []

export const RuntimeImageBuilderPageClient = ({ images: source, ...input }: BuilderInput) => {
  const { data: read } = useStreamed(source)
  const builder = useRuntimeImageBuilderController({ ...input, images: read?.ok === false ? noImages : read?.data })
  return (
    <CustomBuilderContent
      builder={builder}
      imagesFailed={read?.ok === false}
    />
  )
}
export const RuntimeImageBuilderPageLoading = () => {
  const builder = useRuntimeImageBuilderController({
    contextFiles: [],
    images: undefined,
    initialJob: null,
    recipes: []
  })
  return (
    <CustomBuilderContent
      builder={builder}
      loading
    />
  )
}
