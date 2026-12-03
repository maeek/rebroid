export const maxWorkflowInputs = 32

export function workflowInputKey(value: unknown): string | undefined {
  if (typeof value === 'object' && value !== null && '$input' in value && typeof value.$input === 'string') {
    return value.$input
  }
}
