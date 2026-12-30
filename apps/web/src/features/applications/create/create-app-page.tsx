'use client'

import type { ComponentProps } from 'react'
import { useStreamed } from '@/hooks/use-streamed'
import { EditorPage } from '@/shared/ui/page/editor-page'
import { CreateAppForm } from './create-app-form'
import type { PlatformImage } from '@/shared/contracts/platform'
import type { PageRead, Streamed } from '@/shared/model/streamed'
import type { DefaultImagePlayServices } from '@rebroid/core/contracts/android-devices'

const noImages: PlatformImage[] = []

/** The form is in use at once. Only what depends on the images waits for the container engine. */
export const CreateAppPage = ({
  images: imagesSource,
  defaultImagePlayServices: playServicesSource,
  ...form
}: Omit<
  ComponentProps<typeof CreateAppForm>,
  'images' | 'imagesRead' | 'defaultImagePlayServices' | 'playServicesWaiting' | 'loading'
> & {
  images: Streamed<PageRead<PlatformImage[]>>
  defaultImagePlayServices: Streamed<DefaultImagePlayServices | null>
}) => {
  const { data: images } = useStreamed(imagesSource)
  const { data: defaultImagePlayServices } = useStreamed(playServicesSource)
  let imagesRead: ComponentProps<typeof CreateAppForm>['imagesRead']
  if (!images) imagesRead = 'waiting'
  else if (!images.ok) imagesRead = 'failed'
  return (
    <EditorPage
      width='full'
      className='gap-2'
    >
      <CreateAppForm
        {...form}
        images={images?.ok ? images.data : noImages}
        imagesRead={imagesRead}
        defaultImagePlayServices={defaultImagePlayServices}
        playServicesWaiting={defaultImagePlayServices === undefined}
      />
    </EditorPage>
  )
}
