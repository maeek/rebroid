import { redirect } from 'next/navigation'
import { pagePath } from '@/shared/navigation/path'

export default function LandingPageEntry() {
  redirect(pagePath('/machines'))
}
