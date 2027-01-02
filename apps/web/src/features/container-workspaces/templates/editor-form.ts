import { workspaceTemplateLimits } from '@rebroid/core/contracts/container-workspace-values'
import { useTranslations } from 'next-intl'
import { useFormatters } from '@/lib/use-formatters'
import { displayNameLength } from '@/shared/model/input-limits'
import { sizeLimits } from '../create/workspace-draft'
import { imageIdText } from './template-draft'
import type { DraftProblems, TemplateDraft } from './template-draft'
import type { UserGroupOption } from '@/shared/contracts/auth-user'
import type { ContainerWorkspaceCatalog, WorkspaceServers } from '@/shared/contracts/container-workspaces'
import type { EgressGatewayOption } from '@/shared/contracts/egress-gateways'
import type { PageRead, Streamed } from '@/shared/model/streamed'

/** What a template can be made of. */
export type TemplateOptions = {
  catalog: ContainerWorkspaceCatalog
  groups: readonly UserGroupOption[]
  /** Undefined while they are being read, and null when they could not be. */
  gateways?: readonly EgressGatewayOption[] | null
  /** Where containers can run. Undefined while that is being read, and null when it could not be. */
  servers?: WorkspaceServers['servers'] | null
  /** Whether internet traffic can go through a gateway in this deployment. */
  egressRouting: boolean
}

/** How a page of the editor gets them. The gateways come from the container engine and the servers from their agents, so nothing waits for them. */
export type TemplateOptionReads = {
  options: Streamed<PageRead<Omit<TemplateOptions, 'gateways' | 'servers'>>>
  gateways: Streamed<NonNullable<TemplateOptions['gateways']> | null>
  servers: Streamed<NonNullable<TemplateOptions['servers']> | null>
}

export type FieldErrors = Partial<Record<keyof TemplateDraft, string>>

/** What every section of the editor works on. */
export type EditorForm = TemplateOptions & {
  draft: TemplateDraft
  errors: FieldErrors
  update: (patch: Partial<TemplateDraft>) => void
}

/**
 * Words the problems of a draft. What may still be typed is left alone until `submitted`: an address for the list
 * always, and the name and the reference of a new template.
 */
export const useDraftErrors = (
  draft: TemplateDraft,
  problems: DraftProblems,
  catalog: ContainerWorkspaceCatalog,
  { submitted, existing }: { submitted: boolean; existing: boolean }
): FieldErrors => {
  const t = useTranslations('workspaceTemplates.problems')
  const formatters = useFormatters()
  const { memoryGib, cpus } = sizeLimits(catalog)
  const { containersPerUser, idleMinutes, commandArguments, commandArgument } = workspaceTemplateLimits
  const outOfRange = ({ min, max }: { min: number; max: number }) =>
    t('outOfRange', { min: formatters.number(min), max: formatters.number(max) })

  const complete = submitted || existing
  const errors: FieldErrors = {}
  if (problems.name && complete) errors.name = t('nameTooShort', { min: displayNameLength.min })
  if (problems.image && draft.image.source === 'catalogue')
    errors.image = t('imageUnknown', { id: imageIdText(draft.image.id) })
  else if (problems.image && complete) errors.image = t('imageReference')
  if (problems.memoryGib) errors.memoryGib = outOfRange(memoryGib)
  if (problems.cpus) errors.cpus = outOfRange(cpus)
  if (problems.localEntry && submitted) errors.localEntry = t('localNotAdded')
  if (problems.egressGatewayId && submitted) errors.egressGatewayId = t('gatewayMissing')
  if (problems.servers) errors.servers = t(problems.servers as 'serversMissing')
  if (problems.containersPerUser) errors.containersPerUser = outOfRange(containersPerUser)
  if (problems.idleMinutes) errors.idleMinutes = outOfRange(idleMinutes)
  if (problems.environment) errors.environment = t('variables')
  if (problems.commandLine)
    errors.commandLine = t(problems.commandLine as 'commandTooLong', {
      arguments: commandArguments,
      length: commandArgument
    })
  return errors
}
