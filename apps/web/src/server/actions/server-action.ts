import 'server-only'
import { runSafeAction } from './safe-action'
import { parseActionInput, type ActionInputOptions } from './validated-action'
import type { ActionResult } from '@/shared/actions/action-result'
import type { z } from 'zod'

/**
 * A Server Action: it authorizes the account, checks what the browser sent, runs, and answers with a result instead of
 * throwing. Who may do it never depends on the input. An action where it does uses `runSafeAction` itself.
 */
export const serverAction =
  <Access, Input extends z.ZodType, Result>({
    access,
    input,
    invalid,
    run,
    failure,
    logLabel
  }: {
    /** Refuses with an error. Its answer, such as the account, is handed to `run`. */
    access: () => Promise<Access>
    input: Input
    /** What a refusal of the input says. */
    invalid?: ActionInputOptions
    run: (input: z.output<Input>, access: Access, requestId: string) => Promise<Result>
    /** What the person reads when an error has no text for them. */
    failure: string
    logLabel?: string
  }) =>
  async (value: z.input<Input>): Promise<ActionResult<Result>> =>
    runSafeAction(
      async requestId => {
        const allowed = await access()
        return run(parseActionInput(input, value, invalid), allowed, requestId)
      },
      { fallbackMessage: failure, ...(logLabel && { logLabel }) }
    )
