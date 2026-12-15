import type { ChangeEvent, RefObject } from 'react'
import { IconFiles, IconFolderOpen, IconTrash, IconUpload } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { FileUploadField } from '@/components/ui/file-upload-field'
import { FormField } from '@/components/ui/form-field'
import { Input } from '@/components/ui/input'
import { MultiSelectCombobox } from '@/components/ui/multi-select-combobox'
import { MutationButton } from '@/components/ui/mutation-button'
import { Section } from '@/components/ui/section'
import { Skeleton } from '@/components/ui/skeleton'
import { PlatformResourceSection } from '@/shared/ui/platform/platform-resource-section'
import { detectedContextStatusVariant, directoryInputProps } from '../model/context-selection'
import type { LocalBuildContextFile, ResolvedContextReference } from '../model/dockerfile-context-types'
import type { ContainerImageBuildContextFile } from '@/shared/contracts/platform'

/** Local folder or files the Dockerfile sources are matched against. */
type LocalContextControls = {
  files: LocalBuildContextFile[]
  label: string | null
  fileInputRef: RefObject<HTMLInputElement | null>
  folderInputRef: RefObject<HTMLInputElement | null>
  connecting: boolean
  onConnectFolder: () => void
  onFileInputChange: (event: ChangeEvent<HTMLInputElement>) => void
  onFolderInputChange: (event: ChangeEvent<HTMLInputElement>) => void
}

/** COPY and ADD sources found in the Dockerfile and the upload of their matching local files. */
type DetectedContextControls = {
  references: ResolvedContextReference[]
  uploadableCount: number
  uploadLabel: string
  uploading: boolean
  onUpload: () => void
}

/** Files already uploaded to the build context and which of them the build includes. */
type UploadedContextControls = {
  files: ContainerImageBuildContextFile[]
  selectedIds: Set<string>
  removingId?: string | null
  onToggle: (id: string, checked: boolean) => void
  onRemove: (id: string) => void
}

/** A single file uploaded to an explicit context path. */
type SingleContextUploadControls = {
  file: File | null
  path: string
  progress: number | null
  uploading: boolean
  onFileChange: (file: File | null) => void
  onPathChange: (path: string) => void
  onUpload: () => void
}

type ContextSectionProps = {
  disabled?: boolean
  loading?: boolean
  local: LocalContextControls
  detected: DetectedContextControls
  uploaded: UploadedContextControls
  singleUpload: SingleContextUploadControls
}

type ContextTranslator = ReturnType<typeof useTranslations<'platformImageBuilder.context'>>

const referenceStatusLabel = (t: ContextTranslator, reference: ResolvedContextReference) => {
  if (reference.status === 'uploadable')
    return reference.uploadFiles.length > 0 ? t('status.uploadsOnBuild') : t('status.readyToInclude')
  return t(`status.${reference.status}`)
}

const referenceDetail = (t: ContextTranslator, reference: ResolvedContextReference) => {
  const { reason } = reference.reference
  if (reference.status === 'ignored') return reason ? t(`reasons.${reason}`) : t('detail.ignored')
  if (reference.status === 'unsupported') return reason ? t(`reasons.${reason}`) : t('detail.unsupported')
  if (reference.status === 'missing') return t('detail.missing')
  if (reference.status === 'selected') return t('detail.selected', { count: reference.existingFileIds.length })
  const uploaded = reference.existingFileIds.length
  const local = reference.uploadFiles.length
  if (uploaded > 0 && local > 0) return t('detail.both', { uploaded, local })
  return uploaded > 0 ? t('detail.uploaded', { count: uploaded }) : t('detail.local', { count: local })
}

const LocalContextPicker = ({ local, busy }: { local: LocalContextControls; busy: boolean }) => {
  const t = useTranslations('platformImageBuilder.context')
  const { fileInputRef, folderInputRef, files: localContextFiles, label: localContextLabel } = local
  const { connecting: isConnectingContext, onConnectFolder, onFileInputChange, onFolderInputChange } = local
  return (
    <>
      <input
        ref={folderInputRef}
        type='file'
        multiple
        hidden
        {...directoryInputProps}
        disabled={busy}
        onChange={onFolderInputChange}
      />
      <input
        ref={fileInputRef}
        type='file'
        multiple
        hidden
        disabled={busy}
        onChange={onFileInputChange}
      />
      <div className='flex flex-wrap gap-2'>
        <MutationButton
          type='button'
          variant='secondary'
          pending={isConnectingContext}
          pendingLabel={t('openingFolder')}
          disabled={busy}
          onClick={onConnectFolder}
        >
          <IconFolderOpen className='size-4' />
          {t('chooseFolder')}
        </MutationButton>
        <Button
          type='button'
          variant='ghost'
          disabled={busy || isConnectingContext}
          onClick={() => fileInputRef.current?.click()}
        >
          <IconFiles className='size-4' />
          {t('chooseFiles')}
        </Button>
      </div>
      <p className='min-w-0 break-words text-xs leading-5 text-foreground-muted'>
        {t('localFilesNote', {
          files: localContextLabel
            ? t('localFilesFrom', { count: localContextFiles.length, label: localContextLabel })
            : t('localFiles', { count: localContextFiles.length })
        })}
      </p>
    </>
  )
}

const DetectedContextSources = ({
  detected,
  disabled,
  loading,
  isUploading
}: {
  detected: DetectedContextControls
  disabled: boolean
  loading: boolean
  isUploading: boolean
}) => {
  const t = useTranslations('platformImageBuilder.context')
  const { references: resolvedContextReferences, uploadableCount: detectedUploadableCount } = detected
  const { uploadLabel: detectedContextUploadLabel, uploading: isUploadingDetectedContext } = detected
  return (
    <>
      {resolvedContextReferences.length > 0 ? (
        <ul
          aria-label={t('sources')}
          className='grid max-h-72 gap-4 overflow-y-auto transform-gpu'
        >
          {resolvedContextReferences.map(reference => {
            const label = referenceStatusLabel(t, reference)
            return (
              <li
                key={reference.reference.id}
                className='grid min-w-0 gap-1'
              >
                {loading ? (
                  <Skeleton className='h-12 w-full' />
                ) : (
                  <>
                    <div className='flex min-w-0 flex-wrap items-start justify-between gap-2'>
                      <span className='min-w-0 break-all font-mono text-xs leading-5'>
                        {reference.contextPath ?? reference.reference.source}
                      </span>
                      <Badge
                        className='shrink-0'
                        variant={detectedContextStatusVariant(reference.status)}
                      >
                        {label}
                      </Badge>
                    </div>
                    <p className='text-xs leading-5 text-foreground-muted [overflow-wrap:anywhere]'>
                      {t('sourceLine', {
                        instruction: reference.reference.instruction,
                        line: reference.reference.lineNumber,
                        detail: referenceDetail(t, reference)
                      })}
                    </p>
                  </>
                )}
              </li>
            )
          })}
        </ul>
      ) : (
        <p className='text-sm text-foreground-muted'>{t('noSources')}</p>
      )}
      {detectedUploadableCount > 0 ? (
        <MutationButton
          type='button'
          variant='secondary'
          disabled={disabled || loading || isUploading}
          pending={isUploadingDetectedContext}
          pendingLabel={t('uploadingMatching')}
          onClick={detected.onUpload}
        >
          <IconUpload className='size-4' />
          {detectedContextUploadLabel}
        </MutationButton>
      ) : null}
    </>
  )
}

const UploadedContextFiles = ({ uploaded, busy }: { uploaded: UploadedContextControls; busy: boolean }) => {
  const t = useTranslations('platformImageBuilder.context')
  const {
    files: availableContextFiles,
    selectedIds: selectedContextFileIds,
    removingId: removingContextFileId = null
  } = uploaded
  const selectedFiles = availableContextFiles.filter(file => selectedContextFileIds.has(file.id))
  return availableContextFiles.length > 0 ? (
    <>
      <FormField
        controlId='builder-uploaded-context'
        label={t('uploadedFiles')}
        description={t('uploadedFilesDescription')}
        layout='vertical'
      >
        <MultiSelectCombobox
          disabled={busy}
          options={availableContextFiles.map(file => ({
            value: file.id,
            label: file.contextPath,
            description: file.originalName
          }))}
          value={[...selectedContextFileIds]}
          placeholder={t('searchUploaded')}
          onValueChange={ids => {
            const next = new Set(ids)
            availableContextFiles.forEach(file => {
              if (next.has(file.id) !== selectedContextFileIds.has(file.id))
                uploaded.onToggle(file.id, next.has(file.id))
            })
          }}
        />
      </FormField>
      {selectedFiles.length > 0 ? (
        <ul className='grid gap-2'>
          {selectedFiles.map(file => (
            <li
              key={file.id}
              className='flex min-w-0 items-center justify-between gap-3'
            >
              <span className='break-all font-mono text-xs'>{file.contextPath}</span>
              <MutationButton
                type='button'
                variant='ghost'
                size='icon-sm'
                pending={removingContextFileId === file.id}
                pendingLabel={<span className='sr-only'>{t('deleting')}</span>}
                disabled={busy || removingContextFileId !== null}
                aria-label={t('deleteUploaded', { path: file.contextPath })}
                onClick={() => uploaded.onRemove(file.id)}
              >
                <IconTrash className='size-4' />
              </MutationButton>
            </li>
          ))}
        </ul>
      ) : null}
    </>
  ) : null
}

const SingleContextUpload = ({
  upload,
  busy,
  disabled,
  loading,
  isUploadingDetectedContext
}: {
  upload: SingleContextUploadControls
  busy: boolean
  disabled: boolean
  loading: boolean
  isUploadingDetectedContext: boolean
}) => {
  const t = useTranslations('platformImageBuilder.context')
  const { file: uploadFile, path: uploadPath, progress: uploadProgress, uploading: isUploading } = upload
  return (
    <Section
      surface='plain'
      title={t('singleTitle')}
      description={t('singleDescription')}
      collapsible
    >
      <div className='grid gap-4'>
        <FormField
          controlId='builder-upload-path'
          label={t('path')}
          description={t('pathDescription')}
          layout='vertical'
        >
          <Input
            disabled={busy}
            value={uploadPath}
            onChange={event => upload.onPathChange(event.target.value)}
          />
        </FormField>
        <FormField
          controlId='builder-upload-file'
          label={t('file')}
          layout='vertical'
        >
          <FileUploadField
            aria-label={t('fileInput')}
            disabled={busy}
            pending={isUploading}
            filenameLabel={uploadFile?.name ?? t('noFile')}
            onChange={event => {
              upload.onFileChange(event.target.files?.[0] ?? null)
              event.currentTarget.value = ''
            }}
          />
        </FormField>
        <MutationButton
          type='button'
          variant='secondary'
          disabled={disabled || loading || !uploadFile || !uploadPath.trim() || isUploadingDetectedContext}
          pending={isUploading}
          pendingLabel={uploadProgress === null ? t('uploading') : t('uploadingPercent', { progress: uploadProgress })}
          onClick={upload.onUpload}
        >
          <IconUpload className='size-4' />
          {t('upload')}
        </MutationButton>
      </div>
    </Section>
  )
}

export const ContextSection = ({
  local,
  detected,
  uploaded,
  singleUpload,
  disabled = false,
  loading = false
}: ContextSectionProps) => {
  const t = useTranslations('platformImageBuilder.context')
  const busy = disabled || loading || singleUpload.uploading || detected.uploading
  return (
    <PlatformResourceSection
      surface='plain'
      title={t('title')}
      description={t('description')}
      contentClassName='gap-6'
    >
      <LocalContextPicker
        local={local}
        busy={busy}
      />
      <DetectedContextSources
        detected={detected}
        disabled={disabled}
        loading={loading}
        isUploading={singleUpload.uploading}
      />
      <UploadedContextFiles
        uploaded={uploaded}
        busy={busy}
      />
      <SingleContextUpload
        upload={singleUpload}
        busy={busy}
        disabled={disabled}
        loading={loading}
        isUploadingDetectedContext={detected.uploading}
      />
    </PlatformResourceSection>
  )
}
