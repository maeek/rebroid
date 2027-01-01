import 'server-only'
import { z } from 'zod'

/** For a list that is read whole and answered in pages. */
export const listPageQuery = z.object({
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20)
})

export const listPageOf = <Item extends z.ZodType>(item: Item) => ({
  items: z.array(item),
  total: z.number(),
  page: z.number(),
  pageSize: z.number()
})

export const pageOfList = <Item>(items: readonly Item[], { page, pageSize }: z.output<typeof listPageQuery>) => {
  const start = (page - 1) * pageSize
  return { items: items.slice(start, start + pageSize), total: items.length, page, pageSize }
}
