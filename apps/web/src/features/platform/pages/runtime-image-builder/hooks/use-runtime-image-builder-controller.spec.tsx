import type { ChangeEvent } from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/hooks/use-toast'
import { startImageBuildAction } from '@/server/orchestrator/platform/image-actions'
import { actionOk } from '@/shared/actions/action-result'
import { defaultOrchestratorUiSettings } from '@/shared/model/settings/orchestrator-ui-settings'
import { saveOrchestratorUiSettings } from '@/shared/model/settings/use-orchestrator-ui-settings'
import { uploadRuntimeImageContextFile } from '../upload-runtime-image-context-file'
import { useRuntimeImageBuilderController } from './use-runtime-image-builder-controller'
import type { ContainerImageBuildContextFile, ContainerImageBuildJob } from '@/shared/contracts/platform'

vi.mock('../upload-runtime-image-context-file', () => ({ uploadRuntimeImageContextFile: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn(), sendBff: vi.fn() }))
vi.mock('@/server/orchestrator/platform/image-actions', () => ({
  createImageBuildRecipeAction: vi.fn(),
  removeImageBuildContextFileAction: vi.fn(),
  startImageBuildAction: vi.fn()
}))
vi.mock('@/shared/model/settings/use-orchestrator-ui-settings', () => ({
  saveOrchestratorUiSettings: vi.fn()
}))

const contextFiles = [
  { id: 'apk', contextPath: 'apks/GmsCore.apk' },
  { id: 'permissions', contextPath: 'permissions/privapp-permissions-microg.xml' }
] as ContainerImageBuildContextFile[]

const job = (status: ContainerImageBuildJob['status']): ContainerImageBuildJob =>
  ({
    id: 'job-1',
    buildKind: 'dockerfile_overlay',
    status,
    targetImage: 'local/redroid-microg:14',
    logTail: status === 'running' ? 'Building layer' : ''
  }) as ContainerImageBuildJob

const renderBuilder = (initialJob: ContainerImageBuildJob | null = null) =>
  renderHook(() =>
    useRuntimeImageBuilderController({
      contextFiles,
      images: [],
      initialJob,
      recipes: []
    })
  )

describe('useRuntimeImageBuilderController', () => {
  beforeEach(() => vi.clearAllMocks())

  it('replaces local matches when a different folder is connected', () => {
    const { result } = renderBuilder()
    act(() => result.current.onDockerfileChange('FROM alpine\nCOPY config/ /etc/'))
    const selectFolder = (path: string) => {
      const file = new File([], 'settings.xml')
      Object.defineProperty(file, 'webkitRelativePath', { value: path })
      const input = document.createElement('input')
      Object.defineProperty(input, 'files', { value: [file] })
      act(() =>
        result.current.contextSectionProps.local.onFolderInputChange({
          currentTarget: input
        } as ChangeEvent<HTMLInputElement>)
      )
    }

    selectFolder('first/config/settings.xml')
    expect(result.current.contextSectionProps.detected.references[0].status).toBe('uploadable')
    selectFolder('second/other/settings.xml')
    expect(result.current.contextSectionProps.detected.references[0].status).toBe('missing')
  })

  it('reports context upload counts in Build status before the job is accepted', async () => {
    const first = Promise.withResolvers<ContainerImageBuildContextFile>()
    const second = Promise.withResolvers<ContainerImageBuildContextFile>()
    const build = Promise.withResolvers<Awaited<ReturnType<typeof startImageBuildAction>>>()
    vi.mocked(uploadRuntimeImageContextFile).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    vi.mocked(startImageBuildAction).mockReturnValueOnce(build.promise)
    const { result } = renderBuilder()
    const input = document.createElement('input')
    const files = [new File(['first'], 'first.txt'), new File(['second'], 'second.txt')]
    Object.defineProperty(input, 'files', { value: files })

    act(() => {
      result.current.contextSectionProps.local.onFileInputChange({
        currentTarget: input
      } as ChangeEvent<HTMLInputElement>)
      result.current.recipeSectionProps.onPatchValues({ gmsMode: 'none' })
      result.current.onDockerfileChange('FROM alpine:3\nCOPY first.txt second.txt /tmp/\n')
    })
    act(() => {
      void result.current.startBuild()
    })
    expect(result.current.buildSectionProps).toMatchObject({
      starting: true,
      contextUpload: { completed: 0, total: 2 }
    })
    expect(startImageBuildAction).not.toHaveBeenCalled()

    await act(async () => {
      first.resolve({ id: 'first', contextPath: 'first.txt' } as ContainerImageBuildContextFile)
      await first.promise
    })
    expect(result.current.buildSectionProps.contextUpload).toEqual({ completed: 1, total: 2 })
    await act(async () => {
      second.resolve({ id: 'second', contextPath: 'second.txt' } as ContainerImageBuildContextFile)
      await second.promise
    })
    expect(result.current.buildSectionProps).toMatchObject({ starting: true, contextUpload: null })
    expect(startImageBuildAction).toHaveBeenCalledTimes(1)

    await act(async () => {
      build.resolve(actionOk(job('queued')))
      await build.promise
    })
    expect(result.current.buildSectionProps).toMatchObject({ starting: false, activeJob: { status: 'queued' } })
  })

  it('sets the default image without resending unrelated runtime settings', async () => {
    vi.mocked(saveOrchestratorUiSettings).mockResolvedValue(defaultOrchestratorUiSettings)
    const { result } = renderBuilder(job('succeeded'))
    act(() => result.current.buildSectionProps.onSetAsDefault())
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'Default image updated', variant: 'success' }))
    expect(saveOrchestratorUiSettings).toHaveBeenCalledExactlyOnceWith({
      defaultContainerImage: 'local/redroid-microg:14'
    })
  })
})
