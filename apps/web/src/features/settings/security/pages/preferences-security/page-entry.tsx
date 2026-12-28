import { PreferencesSecurityPageClient } from './page-client'
import { getPreferencesSecurityPageData } from './page-data.server'

export default async function PreferencesSecurityPageEntry() {
  const data = await getPreferencesSecurityPageData()
  return <PreferencesSecurityPageClient {...data} />
}
