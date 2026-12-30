import { useEffect, useState } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'

/** Whether the test dialog is open. A new workflow saved with "Save and test" reopens with ?test=1 to open it. */
export const useTestRequest = () => {
  const searchParams = useSearchParams()
  const pathname = usePathname()
  const state = useState(() => searchParams?.get('test') === '1')
  useEffect(() => {
    if (searchParams?.get('test') !== '1' || !pathname) return
    const params = new URLSearchParams(searchParams.toString())
    params.delete('test')
    const query = params.toString()
    window.history.replaceState(window.history.state, '', query ? `${pathname}?${query}` : pathname)
  }, [pathname, searchParams])
  return state
}
