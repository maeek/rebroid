import 'server-only'
import { actionData } from './operation'
import type { ActionResult } from '@/shared/actions/action-result'

/** The answer of a console action that takes several items, asked for one. */
export const oneResult = async <T>(results: Promise<ActionResult<ActionResult<T>[]>>) => (await actionData(results))[0]
