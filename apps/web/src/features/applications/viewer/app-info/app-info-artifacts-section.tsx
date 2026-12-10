import { Section } from '@/components/ui/section'
import { Visible } from '@/components/ui/visible'
import { failureCodeLabel, failureOperationLabel } from '@/shared/model/failures/application-failure'
import { AppInfoRow } from './app-info-row'
import type { AppDefinition } from '@/features/applications/domain/app-definition'

type ApplicationFailure = NonNullable<AppDefinition['failure']>

const getApkName = (app?: AppDefinition) => app?.apkOriginalName ?? 'No APK uploaded'

const getApkCopyValue = (app?: AppDefinition) => app?.apkOriginalName ?? undefined

const OptionalArtifactRow = ({
  label,
  value,
  copyValue = value
}: {
  label: string
  value?: string
  copyValue?: string
}) => (
  <Visible when={value}>
    <AppInfoRow
      label={label}
      value={value}
      copyValue={copyValue}
    />
  </Visible>
)

const ApplicationFailureRows = ({ failure }: { failure?: ApplicationFailure }) => {
  if (!failure) return null
  const exitCode = failure.exitCode === null ? undefined : String(failure.exitCode)
  return (
    <>
      <AppInfoRow
        label='Last failure'
        value={`${failureCodeLabel(failure.code)} during ${failureOperationLabel(failure.operation).toLowerCase()}`}
        copyValue={`${failure.code}:${failure.operation}`}
      />
      <OptionalArtifactRow
        label='Exit code'
        value={exitCode}
      />
      <OptionalArtifactRow
        label='Technical message'
        value={failure.technical ?? undefined}
      />
    </>
  )
}

export const AppInfoArtifactsSection = ({ app }: { app?: AppDefinition }) => {
  return (
    <Section
      surface='plain'
      title='Artifacts'
      headingSpacing='default'
      contentClassName='flex-col'
    >
      <AppInfoRow
        label='APK'
        value={getApkName(app)}
        copyValue={getApkCopyValue(app)}
      />
      <ApplicationFailureRows failure={app?.failure ?? undefined} />
    </Section>
  )
}
