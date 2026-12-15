'use client'

import { useCallback, type RefObject } from 'react'
import { useTranslations } from 'next-intl'
import { useFailureText } from '@/hooks/use-failure-text'
import { toast } from '@/hooks/use-toast'
import { sendBff } from '@/lib/http/bff'
import { workflowFileName } from './automation-editor-utils'
import { definitionToForm, type AutomationStepForm } from './builder-utils'
import type { EditorSnapshot } from './use-automation-editor-history'
import type { AutomationValidation } from '@/shared/contracts/automation'

export const downloadWorkflowYaml = (name: string, yaml: string) => {
  const url = URL.createObjectURL(new Blob([yaml], { type: 'text/yaml;charset=utf-8' }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `${workflowFileName(name)}.yaml`
  anchor.click()
  URL.revokeObjectURL(url)
}

export const useAutomationWorkflowFiles = ({
  commitEditorChange,
  workflowId,
  importInputRef,
  resetSelectionForSteps,
  setBusy,
  yamlOpen
}: {
  commitEditorChange: (update: () => EditorSnapshot) => void
  workflowId: string | null
  importInputRef: RefObject<HTMLInputElement | null>
  resetSelectionForSteps: (steps: AutomationStepForm[]) => void
  setBusy: (busy: boolean) => void
  yamlOpen: boolean
}) => {
  const t = useTranslations('automationEditor.files')
  const failureText = useFailureText()
  const importWorkflow = useCallback(() => {
    importInputRef.current?.click()
  }, [importInputRef])

  const handleWorkflowImport = useCallback(
    async (file: File | null) => {
      if (!file) return
      setBusy(true)
      try {
        const yaml = await file.text()
        const validation = await sendBff<AutomationValidation>('/api/bff/automations/validate-yaml', { yaml })
        if (!validation.valid || !validation.definition) {
          throw new Error(validation.errors[0] ?? t('invalidYaml'))
        }

        const nextForm = definitionToForm(validation.definition, workflowId)
        commitEditorChange(() => ({
          form: nextForm,
          yamlOpen,
          yamlDraft: validation.yaml ?? yaml
        }))
        resetSelectionForSteps(nextForm.steps)
        toast({ title: t('imported') })
      } catch (error) {
        toast({
          title: t('importFailed'),
          ...failureText.toastFields(error),
          variant: 'danger'
        })
      } finally {
        setBusy(false)
        if (importInputRef.current) importInputRef.current.value = ''
      }
    },
    [t, failureText, commitEditorChange, workflowId, importInputRef, resetSelectionForSteps, setBusy, yamlOpen]
  )

  return {
    handleWorkflowImport,
    importWorkflow
  }
}
