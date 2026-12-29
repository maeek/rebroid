import { nanoCpusPerCpu } from '@rebroid/core/contracts/docker-values'
import { useTranslations } from 'next-intl'
import { useFormatters } from '@/lib/use-formatters'
import { isSecretVariable } from '@/shared/model/secret-values'
import {
  limitsDifference,
  mountDifferences,
  portDifferences,
  restartDifference,
  variableDifferences,
  type ContainerDraft,
  type Difference
} from './container-draft'
import { useMountTypeName, useRestartPolicyName } from './use-setting-names'
import type { ChangeListField, ChangeListItem, ChangeStatus } from '@/shared/ui/change-list/change-list'
import type { ContainerMountInput, ContainerPortInput, ContainerSettingValues } from '@rebroid/core/contracts/docker'

const statusOf = (before: unknown, after: unknown): ChangeStatus => {
  if (before === null) return 'add'
  return after === null ? 'remove' : 'update'
}

type FieldTexts<Item> = { id: string; label: string; text: (item: Item) => string }[]

/** Every field of what is new or gone, and of what was edited only the fields that differ. */
const fieldsOf = <Item>({ before, after }: Difference<Item>, texts: FieldTexts<Item>): ChangeListField[] =>
  texts
    .map(({ id, label, text }) => ({
      id,
      label,
      before: before === null ? null : text(before),
      after: after === null ? null : text(after)
    }))
    .filter(field => before === null || after === null || field.before !== field.after)

/** What an edit would change, as the review lists it. */
export const useChangeItems = () => {
  const t = useTranslations('platformContainerEdit')
  const mountTypeName = useMountTypeName()
  const policyName = useRestartPolicyName()
  const formatters = useFormatters()

  const portTexts: FieldTexts<ContainerPortInput> = [
    { id: 'hostIp', label: t('ports.hostIp'), text: ({ hostIp }) => hostIp ?? t('ports.everyAddress') },
    {
      id: 'hostPort',
      label: t('ports.hostPort'),
      text: ({ hostPort }) => (hostPort === null ? t('ports.freePort') : String(hostPort))
    },
    { id: 'containerPort', label: t('ports.containerPort'), text: ({ containerPort }) => String(containerPort) },
    { id: 'protocol', label: t('ports.protocol'), text: ({ protocol }) => protocol.toUpperCase() }
  ]
  const mountSource = ({ type, source }: ContainerMountInput) =>
    source ?? t(type === 'tmpfs' ? 'mounts.inMemory' : 'mounts.volumeName')
  const mountTexts: FieldTexts<ContainerMountInput> = [
    { id: 'type', label: t('mounts.type'), text: ({ type }) => mountTypeName(type) },
    { id: 'source', label: t('mounts.source'), text: mountSource },
    { id: 'target', label: t('mounts.target'), text: ({ target }) => target },
    {
      id: 'readOnly',
      label: t('mounts.readOnly'),
      text: ({ readOnly }) => t(readOnly ? 'changes.yes' : 'changes.no')
    }
  ]
  const limitTexts: FieldTexts<ContainerSettingValues['limits']> = [
    {
      id: 'memory',
      label: t('limits.memory'),
      text: ({ memoryBytes }) => (memoryBytes === null ? t('changes.noLimit') : formatters.memorySize(memoryBytes))
    },
    {
      id: 'cpus',
      label: t('limits.cpus'),
      text: ({ nanoCpus }) => (nanoCpus === null ? t('changes.noLimit') : formatters.number(nanoCpus / nanoCpusPerCpu))
    }
  ]
  const restartTexts: FieldTexts<{ name: string; maximumRetries: number }> = [
    { id: 'policy', label: t('limits.policy'), text: ({ name }) => policyName(name) },
    {
      id: 'retries',
      label: t('changes.retries'),
      text: ({ maximumRetries }) => (maximumRetries === 0 ? t('changes.noLimit') : formatters.number(maximumRetries))
    }
  ]

  return (draft: ContainerDraft, values: ContainerSettingValues): ChangeListItem[] => {
    const limits = limitsDifference(draft, values)
    const restart = restartDifference(draft, values)
    return [
      ...variableDifferences(draft, values).map(({ id, before, after }) => ({
        id: `variable/${id}`,
        title: id,
        status: statusOf(before, after),
        fields: [
          {
            id: 'value',
            label: t('changes.value'),
            before,
            after,
            secret: isSecretVariable(id, before ?? '') || isSecretVariable(id, after ?? '')
          }
        ]
      })),
      ...portDifferences(draft, values).map(difference => {
        const { containerPort, protocol } = difference.after ?? difference.before
        return {
          id: difference.id,
          title: t('changes.port', { port: `${containerPort}/${protocol}` }),
          status: statusOf(difference.before, difference.after),
          fields: fieldsOf(difference, portTexts)
        }
      }),
      ...mountDifferences(draft, values).map(difference => ({
        id: difference.id,
        title: (difference.after ?? difference.before).target,
        status: statusOf(difference.before, difference.after),
        fields: fieldsOf(difference, mountTexts)
      })),
      ...(limits
        ? [
            {
              id: 'limits',
              title: t('changes.limits'),
              status: 'update' as const,
              fields: fieldsOf({ id: 'limits', ...limits }, limitTexts)
            }
          ]
        : []),
      ...(restart
        ? [
            {
              id: 'restart',
              title: t('changes.restart'),
              status: 'update' as const,
              fields: fieldsOf({ id: 'restart', ...restart }, restartTexts)
            }
          ]
        : [])
    ]
  }
}
