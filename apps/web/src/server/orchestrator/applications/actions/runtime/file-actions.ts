'use server'

import {
  createRuntimeDirectorySchema,
  renameRuntimeFileSchema,
  runtimeFilePathField
} from '@rebroid/core/contracts/android-runtime'
import { runBulk } from '@/server/actions/run-bulk'
import { runSafeAction } from '@/server/actions/safe-action'
import { parseActionInput } from '@/server/actions/validated-action'
import { recordApplicationAudit } from '@/server/audit/application-event'
import { orchestratorAppRuntimeClient } from '../../runtime-client'
import { assertCanManageApplicationFiles } from '../../runtime-file-access'
import { applicationTarget } from '../common/action-input'

const pathMessage = { message: 'Choose a file or folder inside /data with a valid name.' }
const directoryInput = createRuntimeDirectorySchema.extend(applicationTarget.shape)
const renameInput = renameRuntimeFileSchema.extend(applicationTarget.shape)
const deleteInput = applicationTarget.extend({ path: runtimeFilePathField })

export const createApplicationRuntimeDirectoryAction = async (
  applicationId: string,
  requestedParentPath: string,
  requestedName: string
) =>
  runSafeAction(
    async () => {
      const { id, parentPath, name } = parseActionInput(
        directoryInput,
        { id: applicationId, parentPath: requestedParentPath, name: requestedName },
        pathMessage
      )
      const { app, user } = await assertCanManageApplicationFiles(id)
      const result = await orchestratorAppRuntimeClient.createRuntimeDirectory(id, { parentPath, name }, user)
      recordApplicationAudit(
        user.ownerUserId,
        'application.file.directory.create',
        { id, name: app.name },
        { path: result.path, name: result.name, type: result.type }
      )
      return result
    },
    { fallbackMessage: 'Could not create the folder.', logLabel: 'createApplicationRuntimeDirectoryAction failed' }
  )

export const renameApplicationRuntimeFileAction = async (
  applicationId: string,
  requestedPath: string,
  requestedName: string
) =>
  runSafeAction(
    async () => {
      const { id, path, name } = parseActionInput(
        renameInput,
        { id: applicationId, path: requestedPath, name: requestedName },
        pathMessage
      )
      const { app, user } = await assertCanManageApplicationFiles(id)
      const result = await orchestratorAppRuntimeClient.renameRuntimeFile(id, { path, name }, user)
      recordApplicationAudit(
        user.ownerUserId,
        'application.file.rename',
        { id, name: app.name },
        { path, destinationPath: result.path, type: result.type }
      )
      return result
    },
    { fallbackMessage: 'Could not rename the item.', logLabel: 'renameApplicationRuntimeFileAction failed' }
  )

export const deleteApplicationRuntimeFileAction = async (applicationId: string, requestedPath: string) =>
  runSafeAction(
    async () => {
      const { id, path } = parseActionInput(deleteInput, { id: applicationId, path: requestedPath }, pathMessage)
      const { app, user } = await assertCanManageApplicationFiles(id)
      const result = await orchestratorAppRuntimeClient.deleteRuntimeFile(id, path, user)
      recordApplicationAudit(
        user.ownerUserId,
        'application.file.delete',
        { id, name: app.name },
        { path: result.path, type: result.type, recursive: result.type === 'directory' }
      )
      return result
    },
    { fallbackMessage: 'Could not delete the item.', logLabel: 'deleteApplicationRuntimeFileAction failed' }
  )

export const deleteApplicationRuntimeFilesAction = async (applicationId: string, paths: string[]) =>
  runBulk(paths, path => deleteApplicationRuntimeFileAction(applicationId, path))
