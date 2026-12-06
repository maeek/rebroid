import { redirect } from 'next/navigation'

export default async function LegacyApkReview({
  searchParams
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const params = new URLSearchParams()
  for (const [key, values] of Object.entries(await searchParams)) {
    for (const value of Array.isArray(values) ? values : [values]) {
      if (value !== undefined) params.append(key, value)
    }
  }
  const query = params.toString()
  redirect(query ? `/admin/apk-review?${query}` : '/admin/apk-review')
}
