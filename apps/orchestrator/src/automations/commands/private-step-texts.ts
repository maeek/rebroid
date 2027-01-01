/** What a run says about a step that uses a secret, in place of its answer and its error. */
export const privateStepTexts = {
  succeeded:
    'The step succeeded. Its result is hidden because it uses a secret.',
  failed: 'The step failed. The reason is hidden because it uses a secret.',
  uncertain:
    'The step may have been done, so Rebroid does not repeat it. The reason is hidden because it uses a secret.',
} as const;
