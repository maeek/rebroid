import { automationDefinitionFormat, upgradeAutomationDefinition } from '@rebroid/core/automation/definition-upgrade'
import { isWorkflowMachineType, type WorkflowMachineType } from '@rebroid/core/automation/machine-types'
import { isMap, isScalar, isSeq, type Document, type YAMLMap } from 'yaml'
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

/** The type of machine of the text: declared, or the one that saving gives to text in format v2. Null when unknown. */
export const declaredMachineType = (document: Document): WorkflowMachineType | null => {
  const [declared] = machineInputNodes(document)
  if (declared) {
    const type = declared.get('type')
    return isWorkflowMachineType(type) ? type : null
  }
  if (!isOlderFormat(document) || document.errors.length > 0) return null
  const upgraded = upgradeAutomationDefinition(readWhole(document))
  const spec = isRecord(upgraded) ? upgraded.spec : null
  const inputs: unknown[] = isRecord(spec) && Array.isArray(spec.inputs) ? spec.inputs : []
  const machine = inputs.find(input => isRecord(input) && isWorkflowMachineType(input.type))
  return isRecord(machine) && isWorkflowMachineType(machine.type) ? machine.type : null
}

/** What breaks the rules of a machine input: `required: false` or a default. */
export const machineRuleBreaks = (input: YAMLMap) =>
  input.items.flatMap(pair => {
    const key = isScalar(pair.key) ? pair.key : null
    const value = isScalar(pair.value) ? pair.value.value : pair.value
    const breaks = key?.value === 'default' || (key?.value === 'required' && value !== true)
    return breaks && key?.range ? [key.range] : []
  })
