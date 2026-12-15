'use client'

import { useMemo, useRef, useState, type ChangeEvent } from 'react'
import { useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import {
  createImageBuildRecipeAction,
  removeImageBuildContextFileAction,
  startImageBuildAction
} from '@/server/orchestrator/platform/image-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import {
  localBuildContextFilesFromFileList,
  readDirectoryWithPicker,
  supportsDirectoryPicker,
  type LocalBuildContextSelection
} from '../local-build-context-files'
import { buildValidation } from '../model/build-validation'
import {
  contextIdsFromRecipe,
  defaultBuilderValues,
  recipeToValues,
  templateDockerfile,
  type BuilderValues
} from '../model/builder-values'
import { maxSelectedContextFiles, mergeContextFiles } from '../model/context-selection'
import { parseDockerfileContextReferences } from '../model/dockerfile-context-parser'
import { indexBuildContextFiles, resolveDockerfileContextReferences } from '../model/dockerfile-context-resolver'
import { uploadResolvedContextReferences } from '../model/dockerfile-context-upload-planner'
import { uploadRuntimeImageContextFile } from '../upload-runtime-image-context-file'
import { useActiveImageBuild } from './use-active-image-build'
import { useBuildIssueText } from './use-build-issue-text'
import type { LocalBuildContextFile } from '../model/dockerfile-context-types'
import type {
  ContainerImageBuildContextFile,
  ContainerImageBuildJob,
  ContainerImageBuildRecipe,
  PlatformImage
} from '@/shared/contracts/platform'

export const useRuntimeImageBuilderController = ({
  contextFiles,
  images,
  initialJob,
  recipes
}: {
  contextFiles: ContainerImageBuildContextFile[]
  images: PlatformImage[]
  initialJob: ContainerImageBuildJob | null
  recipes: ContainerImageBuildRecipe[]
}) => {
  const failureText = useFailureText()
  const t = useTranslations('platformImageBuilder')
  const issueText = useBuildIssueText()
  const folderInputRef = useRef<HTMLInputElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [values, setValues] = useState<BuilderValues>(defaultBuilderValues)
  const [savedRecipes, setSavedRecipes] = useState(recipes)
  const [availableContextFiles, setAvailableContextFiles] = useState(contextFiles)
  const [selectedContextFileIds, setSelectedContextFileIds] = useState<Set<string>>(() => new Set())
  const [localContextFiles, setLocalContextFiles] = useState<LocalBuildContextFile[]>([])
  const [localContextLabel, setLocalContextLabel] = useState<string | null>(null)
  const [uploadPath, setUploadPath] = useState('apks/GmsCore.apk')
  const [uploadFile, setUploadFile] = useState<File | null>(null)
  const [uploadProgress, setUploadProgress] = useState<number | null>(null)
  const [isUploading, setIsUploading] = useState(false)
  const [isConnectingContext, setIsConnectingContext] = useState(false)
  const [isUploadingDetectedContext, setIsUploadingDetectedContext] = useState(false)
  const [detectedContextUploadProgress, setDetectedContextUploadProgress] = useState<{
    completed: number
    total: number
  } | null>(null)
  const [isSavingRecipe, setIsSavingRecipe] = useState(false)
  const {
    activeJob,
    isRunning: isActiveJobRunning,
    isStarting,
    isCancelling,
    startBuild: startActiveBuild,
    cancelBuild,
    isSettingDefault,
    setAsDefault
  } = useActiveImageBuild(initialJob)
  const [removingContextFileId, setRemovingContextFileId] = useState<string | null>(null)
  const dockerfileContextReferences = useMemo(
    () => parseDockerfileContextReferences(values.dockerfile),
    [values.dockerfile]
  )
  const contextIndex = useMemo(
    () => indexBuildContextFiles(availableContextFiles, localContextFiles),
    [availableContextFiles, localContextFiles]
  )
  const resolvedContextReferences = useMemo(
    () =>
      resolveDockerfileContextReferences({
        index: contextIndex,
        references: dockerfileContextReferences,
        selectedContextFileIds
      }),
    [contextIndex, dockerfileContextReferences, selectedContextFileIds]
  )
  const selectedContextFiles = useMemo(
    () => availableContextFiles.filter(file => selectedContextFileIds.has(file.id)),
    [availableContextFiles, selectedContextFileIds]
  )
  const issues = useMemo(
    () => buildValidation(values, selectedContextFiles, resolvedContextReferences),
    [resolvedContextReferences, selectedContextFiles, values]
  )
  const validation = useMemo(
    () => ({ errors: issues.errors.map(issueText), warnings: issues.warnings.map(issueText) }),
    [issueText, issues]
  )
  const detectedUploadableCount = useMemo(
    () => resolvedContextReferences.filter(reference => reference.status === 'uploadable').length,
    [resolvedContextReferences]
  )
  const canStart =
    issues.errors.length === 0 &&
    !isStarting &&
    !isCancelling &&
    !isUploading &&
    !isUploadingDetectedContext &&
    !isActiveJobRunning &&
    !removingContextFileId

  const patchValues = (patch: Partial<BuilderValues>) => setValues(current => ({ ...current, ...patch }))
  const applyTemplate = (androidVersion: string) => {
    const baseImage = `redroid/redroid:${androidVersion}.0.0-latest`
    setValues(current => ({
      ...current,
      name: `Redroid ${androidVersion} microG overlay`,
      targetImage: `local/redroid-microg:${androidVersion}`,
      baseImage,
      androidVersion,
      runtimeKind: 'redroid',
      gmsMode: 'microg',
      signatureSpoofing: 'external_required',
      dockerfile: templateDockerfile(baseImage)
    }))
  }

  const handleUpload = async () => {
    if (!uploadFile) return
    setIsUploading(true)
    setUploadProgress(0)
    try {
      const uploaded = await uploadRuntimeImageContextFile({
        contextPath: uploadPath,
        file: uploadFile,
        failureMessage: t('toasts.contextUploadFailure'),
        onProgress: setUploadProgress
      })
      setAvailableContextFiles(current => [uploaded, ...current])
      setSelectedContextFileIds(current => new Set(current).add(uploaded.id))
      setUploadFile(null)
      setUploadProgress(null)
      toast({ title: t('toasts.contextUploaded'), variant: 'success' })
    } catch (error) {
      toast({
        title: t('toasts.contextUploadFailed'),
        ...failureText.toastFields(error),
        variant: 'danger'
      })
    } finally {
      setIsUploading(false)
    }
  }

  const applyLocalContextSelection = (selection: LocalBuildContextSelection) => {
    setLocalContextFiles(selection.files)
    setLocalContextLabel(selection.label)
    toast({
      title: t('toasts.localConnected'),
      description: t('toasts.localConnectedDescription', { count: selection.files.length, label: selection.label }),
      variant: 'success'
    })
  }

  const connectFolder = async () => {
    if (!supportsDirectoryPicker()) {
      folderInputRef.current?.click()
      return
    }

    setIsConnectingContext(true)
    try {
      applyLocalContextSelection(await readDirectoryWithPicker(t('context.localFolder')))
    } catch (error) {
      const name = error instanceof DOMException ? error.name : null
      if (name !== 'AbortError') {
        toast({
          title: t('toasts.connectFailed'),
          ...failureText.toastFields(error),
          variant: 'danger'
        })
      }
    } finally {
      setIsConnectingContext(false)
    }
  }

  const handleLocalFileInput = (event: ChangeEvent<HTMLInputElement>, useRelativePath: boolean) => {
    const files = event.currentTarget.files
    if (!files || files.length === 0) return

    applyLocalContextSelection(
      localBuildContextFilesFromFileList(files, {
        fallbackRootLabel: useRelativePath ? t('context.selectedFolder') : t('context.selectedFiles'),
        useRelativePath
      })
    )
    event.currentTarget.value = ''
  }

  const uploadDetectedContext = async () => {
    setIsUploadingDetectedContext(true)
    setDetectedContextUploadProgress({ completed: 0, total: 0 })
    try {
      const result = await uploadResolvedContextReferences({
        contextFileLimit: maxSelectedContextFiles,
        onProgress: setDetectedContextUploadProgress,
        resolvedReferences: resolvedContextReferences,
        selectedContextFileIds,
        upload: file =>
          uploadRuntimeImageContextFile({
            contextPath: file.contextPath,
            file: file.file,
            failureMessage: t('toasts.contextUploadFailure')
          })
      })
      setAvailableContextFiles(current => mergeContextFiles(current, result.uploadedFiles))
      setSelectedContextFileIds(result.selectedIds)
      return result.selectedIds
    } finally {
      setIsUploadingDetectedContext(false)
      setDetectedContextUploadProgress(null)
    }
  }

  const handleUploadDetectedContext = async () => {
    try {
      const nextSelectedIds = await uploadDetectedContext()
      toast({
        title: t('toasts.contextReady'),
        description: t('toasts.contextReadyDescription', { count: nextSelectedIds.size }),
        variant: 'success'
      })
    } catch (error) {
      toast({
        title: t('toasts.detectedUploadFailed'),
        ...failureText.toastFields(error),
        variant: 'danger'
      })
    }
  }

  const removeContextFile = async (id: string) => {
    if (removingContextFileId) return
    setRemovingContextFileId(id)
    try {
      unwrapActionResult(await removeImageBuildContextFileAction(id))
      setAvailableContextFiles(current => current.filter(file => file.id !== id))
      setSelectedContextFileIds(current => {
        const next = new Set(current)
        next.delete(id)
        return next
      })
    } catch (error) {
      toast({
        title: t('toasts.removeFailed'),
        ...failureText.toastFields(error),
        variant: 'danger'
      })
    } finally {
      setRemovingContextFileId(null)
    }
  }

  const saveRecipe = async () => {
    setIsSavingRecipe(true)
    try {
      const recipe = unwrapActionResult(
        await createImageBuildRecipeAction({
          ...values,
          androidVersion: values.androidVersion || null,
          architecture: values.architecture || null,
          contextFileIds: [...selectedContextFileIds]
        })
      )
      setSavedRecipes(current => [recipe, ...current])
      toast({ title: t('toasts.recipeSaved'), variant: 'success' })
    } catch (error) {
      toast({
        title: t('toasts.recipeSaveFailed'),
        ...failureText.toastFields(error),
        variant: 'danger'
      })
    } finally {
      setIsSavingRecipe(false)
    }
  }

  const startBuild = async () => {
    if (!canStart) return
    await startActiveBuild(async () => {
      const resolvedContextFileIds =
        detectedUploadableCount > 0 ? await uploadDetectedContext() : selectedContextFileIds
      return unwrapActionResult(
        await startImageBuildAction({
          ...values,
          androidVersion: values.androidVersion || null,
          architecture: values.architecture || null,
          contextFileIds: [...resolvedContextFileIds]
        })
      )
    }, t('toasts.buildStarted'))
  }

  const selectRecipe = (id: string) => {
    const recipe = savedRecipes.find(item => item.id === id)
    if (!recipe) return
    setValues(recipeToValues(recipe))
    setSelectedContextFileIds(new Set(contextIdsFromRecipe(recipe)))
  }
  const toggleContextFile = (id: string, checked: boolean) => {
    setSelectedContextFileIds(current => {
      const next = new Set(current)
      if (checked) next.add(id)
      else next.delete(id)
      return next
    })
  }

  return {
    canStart,
    isStarting,
    startingLabel:
      isStarting && isUploadingDetectedContext ? t('actions.uploadingContext') : t('actions.startingBuild'),
    isActiveJobRunning,
    startBuild,
    dockerfile: values.dockerfile,
    onDockerfileChange: (dockerfile: string) => patchValues({ dockerfile }),
    validation,
    recipeSectionProps: {
      images,
      isSavingRecipe,
      recipes: savedRecipes,
      values,
      onApplyTemplate: applyTemplate,
      onPatchValues: patchValues,
      onSaveRecipe: () => void saveRecipe(),
      onSelectRecipe: selectRecipe
    },
    contextSectionProps: {
      local: {
        files: localContextFiles,
        label: localContextLabel,
        fileInputRef,
        folderInputRef,
        connecting: isConnectingContext,
        onConnectFolder: () => void connectFolder(),
        onFileInputChange: (event: ChangeEvent<HTMLInputElement>) => handleLocalFileInput(event, false),
        onFolderInputChange: (event: ChangeEvent<HTMLInputElement>) => handleLocalFileInput(event, true)
      },
      detected: {
        references: resolvedContextReferences,
        uploadableCount: detectedUploadableCount,
        uploadLabel: detectedContextUploadProgress
          ? t('context.uploadProgress', detectedContextUploadProgress)
          : t('context.prepareMatching'),
        uploading: isUploadingDetectedContext,
        onUpload: () => void handleUploadDetectedContext()
      },
      uploaded: {
        files: availableContextFiles,
        selectedIds: selectedContextFileIds,
        removingId: removingContextFileId,
        onToggle: toggleContextFile,
        onRemove: (id: string) => void removeContextFile(id)
      },
      singleUpload: {
        file: uploadFile,
        path: uploadPath,
        progress: uploadProgress,
        uploading: isUploading,
        onFileChange: setUploadFile,
        onPathChange: setUploadPath,
        onUpload: () => void handleUpload()
      }
    },
    buildSectionProps: {
      activeJob,
      starting: isStarting,
      contextUpload: isStarting ? detectedContextUploadProgress : null,
      isActiveJobRunning,
      isCancelling,
      isSettingDefault,
      onCancelBuild: () => void cancelBuild(),
      onSetAsDefault: () => void setAsDefault()
    }
  }
}
