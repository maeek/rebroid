import { useTranslations } from 'next-intl'
import { useFormatters } from '@/lib/use-formatters'
import { parseCommandLine } from '@/shared/model/command-line'
import { memoryMbOf } from '../create/workspace-draft'
import { useServerName } from './servers-section'
import { hasInternet, takesArguments, type TemplateDraft } from './template-draft'
import type { TemplateOptions } from './editor-form'

const bytesPerMb = 1024 ** 2

/** Joins what is set, for one line. */
const line = (parts: readonly (string | false | null)[]) => parts.filter(Boolean).join(' · ')

/** The draft in one line for each section. */
export const useDraftSummary = (draft: TemplateDraft, { catalog, groups, gateways, servers }: TemplateOptions) => {
  const t = useTranslations('workspaceTemplates')
  const formatters = useFormatters()
  const serverName = useServerName(servers)
  const gateway = gateways?.find(({ id }) => id === draft.egressGatewayId)
  const variables = draft.environment.filter(({ name }) => name.trim()).length
  const { command } = parseCommandLine(draft.commandLine)

  const internet = () => {
    if (!hasInternet(draft)) return t('editor.summary.noInternet')
    if (!draft.egressGatewayId || gateways === undefined) return t('editor.summary.internet')
    return t('editor.summary.internetThrough', { gateway: gateway?.name ?? t('editor.gatewayUnknown') })
  }
  const access = () => {
    if (draft.audience === 'everyone') return t('access.everyone')
    const names = groups.filter(({ id }) => draft.groupIds.includes(id)).map(({ name }) => name)
    return names.length > 0 ? names.join(', ') : t('access.nobody')
  }
  const idleMinutes = { deployment: catalog.idleMinutes, own: Number(draft.idleMinutes), never: null }[draft.idleStop]

  const memoryGib = Number(draft.memoryGib)
  const cpus = Number(draft.cpus)

  return {
    size: line([
      memoryGib > 0 && formatters.memorySize(memoryMbOf(memoryGib) * bytesPerMb),
      cpus > 0 && t('editor.cpusValue', { cpus })
    ]),
    /** Null while Rebroid's own server is all there is. */
    servers:
      (servers?.length ?? 0) < 2 && !draft.servers
        ? null
        : (draft.servers?.map(serverName).join(', ') ?? t('editor.servers.any')),
    home: t(`home.${draft.home}`),
    access: access(),
    network: line([
      internet(),
      draft.access === 'unrestricted' && t('editor.summary.allLocal'),
      draft.access !== 'unrestricted' &&
        draft.localNetworks.length > 0 &&
        t('editor.summary.local', { count: draft.localNetworks.length })
    ]),
    limits: line([
      t('editor.summary.containers', { count: Number(draft.containersPerUser) }),
      idleMinutes ? t('editor.summary.idleAfter', { minutes: idleMinutes }) : t('editor.summary.idleNever')
    ]),
    screen:
      line([
        draft.clipboard && t('editor.summary.clipboard'),
        draft.uploads && t('editor.summary.uploads'),
        draft.downloads && t('editor.summary.downloads')
      ]) || t('editor.summary.nothing'),
    startUp:
      line([
        takesArguments(draft, catalog) && draft.appArguments.trim() !== '' && t('editor.summary.arguments'),
        variables > 0 && t('editor.summary.variables', { count: variables }),
        command.length > 0 && t('editor.summary.command')
      ]) || t('editor.summary.default')
  }
}
export type DraftSummary = ReturnType<typeof useDraftSummary>
