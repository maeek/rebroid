import { GeneralSettingsForm } from '../../general-settings-form'
import { getPreferencesGeneralPageData } from './page-data.server'

export default async function PreferencesGeneralPageEntry() {
  const { user } = await getPreferencesGeneralPageData()

  return <GeneralSettingsForm user={user} />
}
