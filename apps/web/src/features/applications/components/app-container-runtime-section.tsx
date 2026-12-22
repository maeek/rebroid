import { useTranslations } from 'next-intl'
import { Disclosure, DisclosureChevron, DisclosureSummary } from '@/components/ui/disclosure'
import { FormField } from '@/components/ui/form-field'
import { Section } from '@/components/ui/section'
import { Textarea } from '@/components/ui/textarea'
import { verticalSettingClassName } from './app-form-utils'

/** The container arguments of a device, folded away until they are needed. */
export const AppContainerRuntimeSection = ({
  label,
  description,
  placeholder,
  value,
  modified,
  onChange
}: {
  label: string
  description: string
  placeholder: string
  value: string
  modified: boolean
  onChange: (value: string) => void
}) => {
  const t = useTranslations('applications.components.containerRuntime')
  return (
    <Section
      surface='plain'
      headingSpacing='default'
      contentClassName='gap-4'
    >
      <Disclosure className='group col-span-full min-w-0'>
        <DisclosureSummary className='touch-control flex min-h-9 cursor-pointer list-none items-center gap-2 text-sm font-medium text-foreground-muted hover:text-foreground'>
          <DisclosureChevron
            direction='right'
            className='size-4'
          />
          {t('arguments')}
        </DisclosureSummary>
        <div className='pt-3'>
          <FormField
            label={label}
            modified={modified}
            description={description}
            layout='vertical'
            className={verticalSettingClassName}
          >
            <Textarea
              className='font-mono'
              rows={5}
              spellCheck={false}
              autoCapitalize='none'
              value={value}
              placeholder={placeholder}
              onChange={event => onChange(event.target.value)}
            />
          </FormField>
        </div>
      </Disclosure>
    </Section>
  )
}
