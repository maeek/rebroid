import 'server-only'
import { userService } from '@/server/auth/user'
import { PublicActionError } from '@/server/errors/public-action-error'
import { starterTemplate } from '@/server/setup/starter-template'
import { readContainerWorkspaceCatalog, readWorkspaceTemplate } from './reads'
import type {
  SaveWorkspaceTemplateInput,
  WorkspaceTemplate,
  WorkspaceTemplateSettings
} from '@/shared/contracts/container-workspaces'

/** What is saved of a template, as the request that saves it, because a save replaces everything but the color. */
export const savedTemplateRequest = (
  { name, description, enabled, image, home, containersPerUser, management }: WorkspaceTemplate,
  groups: readonly { id: string }[]
) => {
  if (!management?.settings)
    throw new PublicActionError(
      'The saved settings of this workspace cannot be read. Open it and save it again first.',
      { code: 'conflict', status: 409, messageKey: 'errors.containerWorkspaces.settingsUnreadable' }
    )
  const { audience, groupIds, imageReference, servers, settings } = management
  return {
    name,
    description,
    enabled,
    image:
      image.id === null
        ? { source: 'own' as const, reference: imageReference ?? '' }
        : { source: 'catalogue' as const, id: image.id },
    home,
    containersPerUser,
    audience,
    // Groups that were deleted since then give nobody access, and a save refuses them.
    groupIds: groupIds.filter(id => groups.some(group => group.id === id)),
    servers,
    settings
  }
}

/** The parts of a template to set. What is left out stays as it is. */
export type WorkspaceTemplateChanges = Partial<Omit<SaveWorkspaceTemplateInput, 'settings'>> & {
  settings?: Partial<Omit<WorkspaceTemplateSettings, 'network' | 'environment'>> & {
    network?: Partial<WorkspaceTemplateSettings['network']>
    /** Every variable it shall have. One without a value keeps the saved one. */
    environment?: { name: string; value?: string }[]
  }
}

const variablesWith = (
  saved: WorkspaceTemplateSettings['environment'],
  wanted: NonNullable<NonNullable<WorkspaceTemplateChanges['settings']>['environment']>
) =>
  wanted.map(({ name, value = saved.find(variable => variable.name === name)?.value }) => {
    if (value === undefined)
      throw new PublicActionError(`The variable ${name} has no saved value. Send one.`, {
        code: 'validation',
        status: 400
      })
    return { name, value }
  })

const withChanges = (
  base: SaveWorkspaceTemplateInput,
  { settings = {}, ...changes }: WorkspaceTemplateChanges
): SaveWorkspaceTemplateInput => {
  const { network, environment, ...options } = settings
  // Naming groups without an audience must not end with a template that everyone may use.
  const audience = changes.audience ?? (changes.groupIds ? 'groups' : base.audience)
  return {
    ...base,
    ...changes,
    audience,
    groupIds: audience === 'groups' ? (changes.groupIds ?? base.groupIds) : [],
    settings: {
      ...base.settings,
      ...options,
      network: { ...base.settings.network, ...network },
      environment: environment ? variablesWith(base.settings.environment, environment) : base.settings.environment
    }
  }
}

/** An own image, whose needs nobody knows, starts with the size of a desktop. */
const ownImageSize = { memoryMb: 2048, cpus: 2 }

/** A new template. What is left out is what the console's editor starts with. */
export const newTemplateRequest = async (
  changes: WorkspaceTemplateChanges & Pick<SaveWorkspaceTemplateInput, 'name' | 'image'>
) => {
  const { name, image } = changes
  const { images, limits } = await readContainerWorkspaceCatalog()
  const known = image.source === 'catalogue' ? images.find(({ id }) => id === image.id) : undefined
  return withChanges(
    starterTemplate({ id: known?.id ?? '', name, defaults: known?.defaults ?? ownImageSize }, limits),
    changes
  )
}

export const changedTemplateRequest = async (id: string, changes: WorkspaceTemplateChanges) =>
  withChanges(savedTemplateRequest(await readWorkspaceTemplate(id), await userService.listGroups()), changes)
