import type { useTranslations } from 'next-intl'

/** Translator for the YAML editor's completions and validation markers. */
export type AutomationYamlTranslator = ReturnType<typeof useTranslations<'automationEditor.yaml'>>
