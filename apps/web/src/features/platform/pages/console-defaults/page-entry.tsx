import { ConsoleDefaultsPageClient } from './page-client'
import { getConsoleDefaultsPageData } from './page-data.server'

export default async function ConsoleDefaultsPageEntry() {
  const { initialSettings } = await getConsoleDefaultsPageData()
  return <ConsoleDefaultsPageClient initialSettings={initialSettings} />
}
