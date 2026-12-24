import { useTranslations } from 'next-intl'
import { OperationProgress } from '@/components/ui/operation-progress'
import type { ContainerWorkspace } from '@/shared/contracts/container-workspaces'

const phases = ['contacting-registry', 'transferring-layers', 'registering'] as const

/** How far the image download of a start is. The number of layers grows while it begins. */
export const PullProgress = ({ pull }: { pull: NonNullable<ContainerWorkspace['pull']> }) => {
  const t = useTranslations('containerWorkspaces.pull')
  const { layersDone, layersTotal } = pull
  // A newer orchestrator may name a phase this console does not know.
  const phase = phases.find(known => known === pull.phase) ?? 'transferring-layers'
  const counted = phase === 'transferring-layers' && layersTotal > 0
  return (
    <div className='mx-auto grid w-full max-w-xs gap-2'>
      <OperationProgress
        label={t('title')}
        value={counted ? (layersDone / layersTotal) * 100 : null}
      />
      <p>{t(`phase.${phase}`)}</p>
      {counted ? <p className='tabular-nums'>{t('layers', { done: layersDone, total: layersTotal })}</p> : null}
    </div>
  )
}
