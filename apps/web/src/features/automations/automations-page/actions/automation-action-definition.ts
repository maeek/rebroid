import type { ComponentType } from 'react'
import type { AutomationCommand } from '@/shared/contracts/automation'
import type { MessageKeys, Messages, NestedKeyOf, useTranslations } from 'next-intl'

export type AutomationActionIconKey =
  | 'alert'
  | 'camera'
  | 'check'
  | 'click'
  | 'clock'
  | 'debug'
  | 'device'
  | 'file'
  | 'file-check'
  | 'file-export'
  | 'file-import'
  | 'files'
  | 'keyboard'
  | 'message'
  | 'mouse'
  | 'network'
  | 'pause'
  | 'play'
  | 'power'
  | 'route'
  | 'restore'
  | 'rotate'
  | 'screenshot'
  | 'search'
  | 'shield'
  | 'sparkles'
  | 'swipe'
  | 'terminal'
  | 'text'
  | 'trash'
  | 'x'

/** Translator for the `automationActions` namespace, passed to non-React helpers such as `summary`. */
export type AutomationActionTranslator = ReturnType<typeof useTranslations<'automationActions'>>

/** A message key in the `automationActions` namespace, resolved when the editor or summary renders. */
export type AutomationActionMessageKey = MessageKeys<
  Messages['automationActions'],
  NestedKeyOf<Messages['automationActions']>
>

export interface AutomationActionEditorProps {
  command?: AutomationCommand
  commands: AutomationCommand[]
  input: Record<string, unknown>
  uiState: Record<string, unknown>
  patchInput: (patch: Record<string, unknown>, uiPatch?: Record<string, unknown>) => void
  replaceInput: (input: Record<string, unknown>) => void
  patchUiState: (patch: Record<string, unknown>) => void
  /** The field that somebody asked for. Asking again gives a new object. */
  focus?: { field?: string }
}

export interface AutomationActionDefinition {
  uses: string
  iconKey: AutomationActionIconKey
  label?: string
  description?: string
  defaultInput: () => Record<string, unknown>
  normalizeInput?: (input: Record<string, unknown>) => Record<string, unknown>
  fromBackendInput?: (input: Record<string, unknown>) => Record<string, unknown>
  summary: (input: Record<string, unknown>, t: AutomationActionTranslator) => string
  /** The summary says every setting in words, so a card with one does not list the settings under it. */
  summaryIsComplete?: boolean
  Editor: ComponentType<AutomationActionEditorProps>
}
