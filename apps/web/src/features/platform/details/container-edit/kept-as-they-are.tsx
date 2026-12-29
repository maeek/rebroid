import { SettingsBlock } from '@/shared/ui/settings/settings-layout'

/** What the container has besides the rows of a section. The form cannot change it, so it stays. */
export const KeptAsTheyAre = ({ label, items }: { label: string; items: readonly string[] }) => (
  <SettingsBlock className='grid gap-1 text-sm'>
    <p className='text-foreground-muted'>{label}</p>
    <ul className='flex flex-wrap gap-x-4 gap-y-1 font-mono text-xs/5'>
      {items.map(item => (
        <li
          key={item}
          className='[overflow-wrap:anywhere]'
        >
          {item}
        </li>
      ))}
    </ul>
  </SettingsBlock>
)
