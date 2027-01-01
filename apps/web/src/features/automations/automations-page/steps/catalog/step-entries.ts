import { useCallback, useContext, useMemo } from 'react'
import { machineTypeTargets, type WorkflowMachineType } from '@rebroid/core/automation/machine-types'
import { isManagementStep, managedKindTargets } from '@rebroid/core/automation/management/action'
import { workflowRunUses } from '@rebroid/core/automation/workflow-run-step'
import { useTranslations } from 'next-intl'
import { storeChoice, useStoredText } from '@/hooks/use-stored-choice'
import { useActionGroupLabel, useCatalogLabel } from '@/i18n/catalog'
import { asDynamicTranslator } from '@/i18n/dynamic-translator'
import { permissionName } from '@/i18n/named-failure-values'
import { featurePresentations } from '@/shared/capabilities'
import { assistantAreas, type AssistantAreaId } from '@/shared/model/settings/assistant-rules'
import {
  automationActionGroups,
  automationActionPresentation,
  type AutomationActionGroup
} from '@/shared/model/workflow-action-presentation'
import { useManagementText } from '../../actions/management/management-text'
import { machineFieldOf } from '../../actions/management/twins'
import { canLoseData } from '../../editor/problems/use-data-loss'
import {
  useOfferedBlocks,
  useOfferedCommands,
  useStepDescription,
  WorkflowMachineTypeContext
} from '../shared/workflow-machine-type'
import { managesRebroid } from './step-groups'
import { searchText, type SearchText } from './step-search'
import type { FeatureFlagKey } from '@/shared/contracts/feature-flags'
import type { StepUnavailable, WorkflowCommand } from '@/shared/contracts/workflow-steps'

const blocks = ['condition', 'switch', 'repeat', 'forEach', 'machines', 'always', 'ref'] as const
export type StepBlock = (typeof blocks)[number]

/** A step that people can add: an action by its `uses`, or a block by its name. */
export type StepEntry = {
  choice: string
  title: string
  about: string
  /** Where it is without a search: among the steps of the machine, or in an area of what Rebroid manages. */
  place: { group: AutomationActionGroup } | { area: AssistantAreaId }
  block?: StepBlock
  reads: boolean
  rare: boolean
  losesData: boolean
  /** Why it cannot be used, in words. */
  unavailable?: string
  /** Works on a machine only, and there is none here. Only a search finds it, to say where it goes. */
  elsewhere?: true
  search: SearchText
}

const presentationOrder = Object.keys(automationActionPresentation)
const presentationRank = ({ uses }: WorkflowCommand) => {
  const rank = presentationOrder.indexOf(uses)
  return rank === -1 ? presentationOrder.length : rank
}

const areaIds = assistantAreas.map(({ id }) => id)

/** The area that the rule of a step is in. Gateways are for administrators, also what containers of theirs do. */
const areaOf = ({ uses, management }: WorkflowCommand): AssistantAreaId => {
  if (uses === workflowRunUses) return 'workflow'
  if (uses.startsWith('rebroid.egressGateway.')) return 'admin'
  const area = management?.rule.split('.')[0]
  return areaIds.find(id => id === area) ?? 'admin'
}

const isFeature = (key: string): key is FeatureFlagKey => Object.hasOwn(featurePresentations, key)

const firstWord = (verb: string) => verb.match(/^[a-z]+/)?.[0] ?? ''

/** Says why a step cannot be used. */
const useUnavailableText = () => {
  const t = useTranslations()
  return useCallback(
    ({ reason, detail }: StepUnavailable) => {
      if (reason === 'administrator') return t('managementSteps.unavailable.administrator')
      if (reason === 'limit') return t('managementSteps.unavailable.limit')
      if (reason === 'permission')
        return t('managementSteps.unavailable.permission', { permission: permissionName(t, detail) })
      const feature = isFeature(detail) ? featurePresentations[detail].name : undefined
      return feature
        ? t('managementSteps.unavailable.feature', { feature: t(`platformFeatures.names.${feature}`) })
        : t('managementSteps.unavailable.featureUnknown')
    },
    [t]
  )
}

/** A step on a named machine is not listed beside the one that does the same on the workflow's own. */
const isOtherHalf = (
  command: WorkflowCommand,
  native: ReadonlySet<string>,
  type: WorkflowMachineType | null | undefined
) => {
  const twin = command.management?.twin
  const kind = twin && native.has(twin) ? machineFieldOf(command)?.kind : undefined
  return Boolean(kind && type && managedKindTargets[kind] === machineTypeTargets[type])
}

/** Every step that can go where the picker adds one, in the order of its groups and areas. */
export const useStepEntries = (commands: readonly WorkflowCommand[], withBlocks: boolean): StepEntry[] => {
  const t = useTranslations('managementSteps')
  const steps = useTranslations('automationSteps')
  const areas = useTranslations('settingsAssistants.area')
  const text = useManagementText()
  const label = useCatalogLabel()
  const groupLabel = useActionGroupLabel()
  const describe = useStepDescription()
  const sayUnavailable = useUnavailableText()
  const type = useContext(WorkflowMachineTypeContext)
  const offered = useOfferedCommands(commands)
  const offeredBlocks = useOfferedBlocks(blocks)
  return useMemo(() => {
    const say = asDynamicTranslator(t)
    const synonym = (group: 'synonym' | 'synonymArea', word: string) =>
      t.has(`${group}.${word}` as 'picker.search') ? say(`${group}.${word}`) : ''

    const blockEntry = (block: StepBlock): StepEntry => {
      const known = {
        condition: [
          label('action', 'flow.condition', 'Condition'),
          steps('blocks.condition'),
          'if branch else condition'
        ],
        switch: [label('action', 'flow.switch', 'Switch'), steps('blocks.switch'), 'case branch switch'],
        repeat: [label('action', 'flow.repeat', 'Repeat'), steps('blocks.repeat'), 'loop while times repeat'],
        ref: [label('action', 'flow.ref', 'Go back'), steps('blocks.goBack'), 'loop jump retry go back'],
        forEach: [t('blocks.forEach'), t('blocks.forEachDescription'), 'loop each list for entry all'],
        machines: [t('blocks.machines'), t('blocks.machinesDescription'), 'other machine vm device container parallel'],
        always: [t('blocks.always'), t('blocks.alwaysDescription'), 'finally clean up cleanup end always']
      } satisfies Record<StepBlock, readonly [string, string, string]>
      const [title, about, keywords] = known[block]
      return {
        choice: block,
        title,
        about,
        place: { group: 'Flow control' },
        block,
        reads: false,
        rare: false,
        losesData: false,
        search: searchText({ title, about, keywords, uses: [block] })
      }
    }

    const native = offered.filter(({ uses }) => !managesRebroid(uses))
    const nativeUses = new Set(native.map(({ uses }) => uses))
    const otherHalves = offered.filter(command => isOtherHalf(command, nativeUses, type))
    // Found by the names of both, because it is listed for both.
    const halves = (uses: string) =>
      otherHalves.filter(({ management }) => management?.twin === uses).map(command => command.uses)

    const nativeEntry = (command: WorkflowCommand): StepEntry => {
      const { uses } = command
      const [group, english, keywords] = automationActionPresentation[uses] ?? [
        'Device & apps' as const,
        command.label || uses
      ]
      const title = label('action', uses, english)
      const about = describe(command)
      return {
        choice: uses,
        title,
        about,
        place: { group },
        reads: false,
        rare: false,
        losesData: canLoseData(command, type),
        unavailable: command.unavailable && sayUnavailable(command.unavailable),
        search: searchText({
          title,
          about,
          uses: [uses, ...halves(uses)],
          keywords: `${english} ${keywords ?? ''} ${groupLabel(group)}`
        })
      }
    }

    const managementEntry = (command: WorkflowCommand): StepEntry => {
      const { uses, management } = command
      const [object = '', verb = ''] = uses.split('.').slice(isManagementStep(uses) ? 1 : 0)
      const title = text.title(uses) ?? command.label
      const about = text.about(uses) ?? command.description
      const area = areaOf(command)
      return {
        choice: uses,
        title,
        about,
        place: { area },
        reads: management?.reads === true,
        rare: management?.rare === true,
        losesData: canLoseData(command, type),
        unavailable: command.unavailable && sayUnavailable(command.unavailable),
        search: searchText({
          title,
          about,
          uses: [uses],
          keywords: [
            command.label,
            areas(`${area}.name`),
            synonym('synonym', firstWord(verb)),
            synonym('synonymArea', object)
          ].join(' ')
        })
      }
    }

    const needsMachine = type === null ? commands.filter(({ needs }) => needs.length > 0) : []
    const elsewhereEntry = (command: WorkflowCommand): StepEntry => ({
      ...nativeEntry(command),
      unavailable: t('picker.needsMachine'),
      elsewhere: true
    })

    return [
      ...(withBlocks ? offeredBlocks.map(blockEntry) : []),
      ...native.toSorted((left, right) => presentationRank(left) - presentationRank(right)).map(nativeEntry),
      ...offered.filter(command => managesRebroid(command.uses) && !otherHalves.includes(command)).map(managementEntry),
      ...needsMachine.map(elsewhereEntry)
    ]
  }, [
    withBlocks,
    commands,
    offered,
    offeredBlocks,
    type,
    t,
    steps,
    areas,
    text,
    label,
    groupLabel,
    describe,
    sayUnavailable
  ])
}

/** Whether a step is about a part of the object, such as a disk, which comes after those about the object itself. */
const isAboutPart = ({ choice }: StepEntry) => /[A-Z]/.test(choice.split('.').at(-1) ?? '')

/** What steps of an area are about, in the order in which the API has them. */
const byObject = (entries: readonly StepEntry[]) => {
  const objectOf = ({ choice }: StepEntry) => choice.split('.').at(-2) ?? ''
  const objects = [...new Set(entries.map(objectOf))]
  return entries.toSorted(
    (left, right) =>
      objects.indexOf(objectOf(left)) - objects.indexOf(objectOf(right)) ||
      Number(isAboutPart(left)) - Number(isAboutPart(right))
  )
}

/** The steps of the machine by their group, and those that manage Rebroid by their area. Empty ones are left out. */
export const groupedEntries = (entries: readonly StepEntry[]) => ({
  groups: automationActionGroups
    .map(group => ({ group, entries: entries.filter(({ place }) => 'group' in place && place.group === group) }))
    .filter(({ entries: own }) => own.length > 0),
  areas: areaIds
    .map(area => {
      const own = byObject(entries.filter(({ place }) => 'area' in place && place.area === area))
      return {
        area,
        count: own.length,
        changes: own.filter(({ reads, rare }) => !reads && !rare),
        reads: own.filter(({ reads, rare }) => reads && !rare),
        rare: own.filter(({ rare }) => rare),
        /** Why none of them can be used, when that is the same for all. */
        unavailable: own.every(({ unavailable }) => unavailable === own[0]?.unavailable)
          ? own[0]?.unavailable
          : undefined
      }
    })
    .filter(({ count }) => count > 0)
})

export type StepGroups = ReturnType<typeof groupedEntries>

/** What people add most to a workflow for each type of machine. */
const commonSteps: Readonly<Record<WorkflowMachineType | 'none', readonly string[]>> = {
  android: ['android.launchPackage', 'android.tapText', 'screen.typeText', 'flow.wait', 'screen.capture', 'condition'],
  'virtual-machine': ['machine.start', 'screen.tapText', 'screen.typeText', 'keyboard.press', 'flow.wait', 'condition'],
  'container-workspace': [
    'screen.tapText',
    'mouse.click',
    'screen.typeText',
    'flow.wait',
    'screen.capture',
    'condition'
  ],
  docker: ['machine.restart', 'container.exec', 'container.readLogs', 'machine.waitForState', 'condition'],
  none: [
    'rebroid.vm.createFromTemplate',
    'rebroid.vm.start',
    'rebroid.workspace.start',
    'machines',
    'forEach',
    'rebroid.notification.send'
  ]
}

const recentKey = 'rebroid-workflow-recent-steps'
const recentLimit = 5

const readRecent = (stored: string | null): string[] => {
  try {
    const value: unknown = JSON.parse(stored ?? '[]')
    return Array.isArray(value) ? value.filter(item => typeof item === 'string') : []
  } catch {
    return []
  }
}

/** The steps that were added last in this browser, and how to remember one. */
export const useRecentSteps = () => {
  const stored = useStoredText(recentKey)
  const recent = useMemo(() => readRecent(stored), [stored])
  const remember = (choice: string) =>
    storeChoice(recentKey, JSON.stringify([choice, ...recent.filter(item => item !== choice)].slice(0, recentLimit)))
  return { recent, remember }
}

/** The steps that are shown before the groups. One that cannot be used is not worth a shortcut. */
export const useShortcuts = (entries: readonly StepEntry[], recent: readonly string[]) => {
  const type = useContext(WorkflowMachineTypeContext)
  return useMemo(() => {
    const pick = (choices: readonly string[]) =>
      choices.flatMap(choice => entries.find(entry => entry.choice === choice && !entry.unavailable) ?? [])
    return {
      recent: pick(recent),
      common: pick(commonSteps[type ?? 'none'].filter(choice => !recent.includes(choice)))
    }
  }, [entries, recent, type])
}
