import { useMemo } from 'react'
import { workflowRunUses } from '@rebroid/core/automation/workflow-run-step'
import { useTranslations } from 'next-intl'
import { asDynamicTranslator } from '@/i18n/dynamic-translator'
import { permissionName } from '@/i18n/named-failure-values'
import type { ManagementField } from '@rebroid/core/automation/management/action'

type Path = readonly string[]
type RootTranslator = ReturnType<typeof useTranslations<never>>

/** The area and the verb in the name of a step, such as `vm` and `create`. */
const nameParts = (uses: string) => {
  const parts = uses.split('.')
  const [area, verb] = uses === workflowRunUses ? parts : parts.slice(1)
  return { area, verb }
}

/**
 * The names under which the texts of a field can be, the most exact first. Most fields read the same everywhere, so
 * they have one text by their own name, and those that do not are told apart by the step, its verb, the object they
 * are in, or the area.
 */
export const fieldKeys = (uses: string, path: Path) => {
  const { area, verb } = nameParts(uses)
  const leaf = path.at(-1) ?? ''
  const parent = path.at(-2)
  return [
    `${area}_${verb}_${path.join('_')}`,
    path.length > 2 ? path.join('_') : undefined,
    path.length > 2 ? path.slice(-3).join('_') : undefined,
    parent && `${parent}_${leaf}`,
    `${area}_${verb}_${leaf}`,
    `${verb}_${leaf}`,
    `${area}_${leaf}`,
    leaf
  ].filter((key): key is string => Boolean(key))
}

/** Words that the page of the same setting has already. */
const sharedOptions: Readonly<Record<string, string>> = {
  color: 'sharedUi.machineColor.colors.*',
  icon: 'virtualMachines.icon.*',
  osPreset: 'virtualMachines.provisioning.presets.*',
  firmware: 'virtualMachines.provisioning.advanced.firmwareOptions.*',
  cpuMode: 'virtualMachines.provisioning.advanced.cpuModes.*',
  clock: 'virtualMachines.provisioning.advanced.clocks.*',
  keyboardLayout: 'virtualMachines.machine.console.layouts.*',
  numa_mode: 'virtualMachines.machine.tuning.numaModeLabels.*',
  lifecycle_poweroff: 'virtualMachines.machine.tuning.actions.*',
  lifecycle_reboot: 'virtualMachines.machine.tuning.actions.*',
  lifecycle_crash: 'virtualMachines.machine.tuning.actions.*',
  vm_getHardware_kind: 'virtualMachines.machine.devices.kinds.*',
  devices_kind: 'virtualMachines.machine.devices.kinds.*',
  defaultViewerPreset: 'platformPages.consoleDefaults.fields.presets.*',
  restartPolicy_name: 'platformContainerEdit.limits.policies.*',
  actionType: 'catalog.maintenanceAction.*',
  rules_kind: 'alerts.rules.kinds.*.label'
}

const managementText = (t: RootTranslator) => {
  const has = (key: string) => t.has(key as 'managementSteps.picker.search')
  const say = asDynamicTranslator(t)
  const first = (keys: readonly string[]) => {
    const key = keys.find(has)
    return key === undefined ? undefined : say(key)
  }
  const ofField = (group: 'field' | 'help' | 'none', uses: string, path: Path) =>
    first(fieldKeys(uses, path).map(key => `managementSteps.${group}.${key}`))
  return {
    title: (uses: string) => {
      const { area, verb } = nameParts(uses)
      return first([`managementSteps.action.${area}.${verb}.name`])
    },
    /** What the step does, in one sentence. */
    about: (uses: string) => {
      const { area, verb } = nameParts(uses)
      return first([`managementSteps.action.${area}.${verb}.about`])
    },
    /** The name of a field. One that names an object is called after its kind where nothing else names it. */
    field: (uses: string, path: Path, field?: ManagementField) =>
      ofField('field', uses, path) ??
      (field?.type === 'resource' ? say(`managementSteps.kind.${field.kind}.name`) : undefined),
    help: (uses: string, path: Path) => ofField('help', uses, path),
    option: (uses: string, path: Path, value: string) => {
      const keys = fieldKeys(uses, path)
      const shared = keys.flatMap(key => sharedOptions[key] ?? []).map(message => message.replace('*', value))
      const own = keys.map(key => `managementSteps.option.${key}.${value.replaceAll('.', '_')}`)
      return first([...own, ...shared])
    },
    /** What an empty value means, such as no limit. */
    none: (uses: string, path: Path) => ofField('none', uses, path) ?? say('managementSteps.none.default'),
    permission: (id: string) => permissionName(t, id)
  }
}

export type ManagementText = ReturnType<typeof managementText>

/** The names and explanations of management steps and their fields, in the active language. */
export const useManagementText = (): ManagementText => {
  const t = useTranslations()
  return useMemo(() => managementText(t), [t])
}
