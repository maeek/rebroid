'use client'

import { useEffect, useRef, useState, type ComponentProps } from 'react'
import {
  IconAdjustments,
  IconClipboard,
  IconFolder,
  IconKeyboard,
  IconLoader2,
  IconUpload,
  IconVolume,
  IconVolumeOff
} from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { FormField } from '@/components/ui/form-field'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import { useDesktopViewport } from '@/hooks/use-desktop-viewport'
import {
  ConsoleToolbarFrame,
  IconAction,
  type ConsoleToolbarFrameProps
} from '@/shared/ui/console-player/console-toolbar-frame'
import { ConsoleToolbarPanel } from '@/shared/ui/console-player/console-toolbar-panel'
import { MachineFilesPanel } from '@/shared/ui/machine-files/machine-files-panel'
import { StreamClipboardPanel } from './stream-clipboard-panel'
import { StreamPicturePanel } from './stream-picture-panel'

/** The controls over the screen of a workspace. */
export const StreamToolbar = ({
  control,
  clipboard,
  picture,
  sound,
  volume,
  files,
  uploading,
  onSound,
  onVolume,
  onKeyboard,
  onUpload,
  ...frame
}: ConsoleToolbarFrameProps & {
  /** The stream takes input. */
  control: boolean
  /** Null while the workspace shares no clipboard. */
  clipboard: ComponentProps<typeof StreamClipboardPanel> | null
  picture: ComponentProps<typeof StreamPicturePanel>
  sound: boolean
  /** In percent. */
  volume: number
  /** The files the workspace gives, or null while it gives none. */
  files: Pick<ComponentProps<typeof MachineFilesPanel>, 'source' | 'revision'> | null
  /** How many files are on their way. */
  uploading: number
  onSound: (on: boolean) => void
  onVolume: (volume: number) => void
  onKeyboard: () => void
  /** Null while the workspace takes no files. */
  onUpload: ((files: File[]) => void) | null
}) => {
  const { connected, fullscreen } = frame
  const t = useTranslations('containerScreen.toolbar')
  const desktop = useDesktopViewport() === true
  const picker = useRef<HTMLInputElement>(null)
  const chooseFiles = () => picker.current?.click()
  const [open, setOpen] = useState<'clipboard' | 'files' | 'sound' | 'picture' | null>(null)
  const panel = (name: NonNullable<typeof open>) => ({
    open: open === name,
    onOpenChange: (next: boolean) =>
      setOpen(current => {
        if (next) return name
        // Another panel may have opened since.
        return current === name ? null : current
      })
  })
  const named = desktop && !fullscreen

  // A click on the screen lands in the frame, and the page only learns that it lost the focus to it.
  useEffect(() => {
    if (!open) return
    let timer: number | undefined
    const onBlur = () => {
      timer = window.setTimeout(() => {
        if (document.activeElement instanceof HTMLIFrameElement) setOpen(null)
      }, 0)
    }
    window.addEventListener('blur', onBlur)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('blur', onBlur)
    }
  }, [open])

  return (
    <ConsoleToolbarFrame
      {...frame}
      input={
        control ? (
          <>
            {clipboard ? (
              <ConsoleToolbarPanel
                {...panel('clipboard')}
                label={t('clipboard')}
                icon={<IconClipboard />}
                named={named}
                align={fullscreen ? 'center' : 'start'}
                disabled={!connected}
              >
                <StreamClipboardPanel {...clipboard} />
              </ConsoleToolbarPanel>
            ) : null}
            {files ? (
              <ConsoleToolbarPanel
                {...panel('files')}
                label={t('files')}
                icon={uploading > 0 ? <IconLoader2 className='motion-safe:animate-spin' /> : <IconFolder />}
                named={named}
                align={fullscreen ? 'center' : 'start'}
                disabled={!connected}
              >
                <MachineFilesPanel
                  {...files}
                  uploading={uploading}
                  onUpload={onUpload && chooseFiles}
                />
              </ConsoleToolbarPanel>
            ) : null}
            {onUpload ? (
              <>
                {files ? null : (
                  <IconAction
                    label={uploading > 0 ? t('uploading', { count: uploading }) : t('upload')}
                    disabled={!connected}
                    onClick={chooseFiles}
                  >
                    {uploading > 0 ? <IconLoader2 className='motion-safe:animate-spin' /> : <IconUpload />}
                  </IconAction>
                )}
                <input
                  ref={picker}
                  type='file'
                  multiple
                  hidden
                  aria-label={t('upload')}
                  onChange={event => {
                    const chosen = [...(event.currentTarget.files ?? [])]
                    event.currentTarget.value = ''
                    if (chosen.length > 0) onUpload(chosen)
                  }}
                />
              </>
            ) : null}
            {desktop ? null : (
              <IconAction
                label={t('keyboard')}
                disabled={!connected}
                onClick={onKeyboard}
              >
                <IconKeyboard />
              </IconAction>
            )}
          </>
        ) : null
      }
      badge={control ? null : <Badge variant='neutral'>{t('viewOnly')}</Badge>}
      view={
        <>
          <ConsoleToolbarPanel
            {...panel('sound')}
            label={t('sound')}
            icon={sound ? <IconVolume /> : <IconVolumeOff />}
            align={fullscreen ? 'center' : 'end'}
            className='w-72'
          >
            <div className='grid gap-4'>
              <FormField
                layout='horizontal'
                label={t('sound')}
              >
                <Switch
                  checked={sound}
                  onCheckedChange={on => onSound(on)}
                  aria-label={t('sound')}
                />
              </FormField>
              <FormField
                layout='vertical'
                label={t('volume')}
              >
                <Slider
                  aria-label={t('volume')}
                  min={0}
                  max={100}
                  step={5}
                  value={[volume]}
                  disabled={!sound}
                  onValueChange={([next]) => onVolume(next)}
                />
              </FormField>
            </div>
          </ConsoleToolbarPanel>
          <ConsoleToolbarPanel
            {...panel('picture')}
            label={t('picture')}
            icon={<IconAdjustments />}
            align={fullscreen ? 'center' : 'end'}
          >
            <StreamPicturePanel {...picture} />
          </ConsoleToolbarPanel>
        </>
      }
    />
  )
}
