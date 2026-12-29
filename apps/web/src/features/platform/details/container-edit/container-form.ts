import type { ContainerDraft, DraftProblems } from './container-draft'
import type { ContainerSettingValues } from '@rebroid/core/contracts/docker'

/** What the sections of the form share. */
export interface ContainerForm {
  /** What the container had when the form opened. */
  values: ContainerSettingValues
  draft: ContainerDraft
  /** What is wrong, as far as it is time to say so. */
  problems: DraftProblems
  update: (patch: Partial<ContainerDraft>) => void
  /** An id for a new row. */
  nextId: () => string
}

export const patchRow = <Row extends { id: string }>(rows: readonly Row[], id: string, patch: Partial<Row>) =>
  rows.map(row => (row.id === id ? { ...row, ...patch } : row))

export const withoutRow = <Row extends { id: string }>(rows: readonly Row[], id: string) =>
  rows.filter(row => row.id !== id)

/** The choices of a list, with the one the engine answered when it is not among them. */
export const choicesWith = (known: readonly string[], current: string) =>
  known.includes(current) ? known : [...known, current]
