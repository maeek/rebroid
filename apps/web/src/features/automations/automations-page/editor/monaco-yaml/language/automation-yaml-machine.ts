import { automationDefinitionFormat, upgradeAutomationDefinition } from '@rebroid/core/automation/definition-upgrade'
import { isWorkflowMachineType, type WorkflowMachineType } from '@rebroid/core/automation/machine-types'
import { isMap, isScalar, isSeq, type Document, type ParsedNode, type YAMLMap } from 'yaml'
import { yamlNodeAtPath, yamlValueOf } from './automation-yaml-ast-utils'
import { isRecord } from './automation-yaml-language-utils'

/** Text in format v2, which saving converts. */
export const isOlderFormat = (document: Document) =>
  isMap(document.contents) && automationDefinitionFormat(document.get('apiVersion')) === 2

/** The machine inputs as written in the text. */
export const machineInputNodes = (document: Document): YAMLMap[] => {
  const inputs = isMap(document.contents) ? document.getIn(['spec', 'inputs'], true) : null
  return isSeq(inputs)
    ? inputs.items.filter((item): item is YAMLMap => isMap(item) && isWorkflowMachineType(item.get('type')))
    : []
}

/** What the text says, or null while an alias in it points nowhere. The parser reports that only here. */
const readWhole = (document: Document): unknown => {
  try {
    return document.toJS()
  } catch {
    return null
  }
}

/**
 * The type of machine of the text: declared, or the one that saving gives to text in format v2. `none` when the
 * workflow runs without a machine, and null when the text does not tell.
 */
export const declaredMachineType = (document: Document): WorkflowMachineType | 'none' | null => {
  const [declared] = machineInputNodes(document)
  if (declared) {
    const type = declared.get('type')
    return isWorkflowMachineType(type) ? type : null
  }
  if (!isOlderFormat(document)) return hasCurrentSteps(document) ? 'none' : null
  if (document.errors.length > 0) return null
  const upgraded = upgradeAutomationDefinition(readWhole(document))
  const spec = isRecord(upgraded) ? upgraded.spec : null
  const inputs: unknown[] = isRecord(spec) && Array.isArray(spec.inputs) ? spec.inputs : []
  const machine = inputs.find(input => isRecord(input) && isWorkflowMachineType(input.type))
  return isRecord(machine) && isWorkflowMachineType(machine.type) ? machine.type : null
}

/** Whether the text is a workflow in today's format, and all of its inputs say what they are. */
const hasCurrentSteps = (document: Document) => {
  if (!isMap(document.contents) || automationDefinitionFormat(document.get('apiVersion')) !== 3) return false
  const inputs = document.getIn(['spec', 'inputs'], true)
  const areTyped = !isSeq(inputs) || inputs.items.every(input => isMap(input) && Boolean(input.get('type')))
  return areTyped && document.hasIn(['spec', 'steps'])
}

/** The type of machine that a step runs on: that of the machines block around it, or that of the workflow. */
export const machineTypeAt = (
  root: ParsedNode | null,
  path: readonly (string | number)[],
  declared: WorkflowMachineType | 'none' | null
) => {
  // Not the step itself, which is the last map on the way.
  for (let length = path.lastIndexOf('steps'); length > 0; length -= 1) {
    const block = yamlNodeAtPath(root, path.slice(0, length))
    if (yamlValueOf(block, 'type') !== 'machines') continue
    const type = yamlValueOf(block, 'machineType')
    return isWorkflowMachineType(type) ? type : null
  }
  return declared
}

/** What breaks the rules of a machine input: `required: false` or a default. */
export const machineRuleBreaks = (input: YAMLMap) =>
  input.items.flatMap(pair => {
    const key = isScalar(pair.key) ? pair.key : null
    const value = isScalar(pair.value) ? pair.value.value : pair.value
    const breaks = key?.value === 'default' || (key?.value === 'required' && value !== true)
    return breaks && key?.range ? [key.range] : []
  })
