'use client'

import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Notice } from '@/components/ui/notice'
import { runOnMachineAction } from '@/server/orchestrator/automations/automation-run-actions'
import { virtualMachineWorkflowRunsPath } from '@/shared/model/workflows/machine-runs-path'
import { MachineWorkflowsSection } from '@/shared/ui/automation/machine-runs/machine-workflows-section'
import { OtherOwnerNotice } from '@/shared/ui/automation/machine-runs/other-owner-notice'
import { RunMachineWorkflow } from '@/shared/ui/automation/machine-runs/run-machine-workflow'

/** What the account may do on a machine's Workflows tab, besides running workflows. */
export type MachineWorkflowAccess = { canViewFullTrace: boolean; canTrySteps: boolean }

/** The Workflows tab. A workflow runs only on machines of its owner, so other machines say why there is nothing here. */
export const MachineWorkflows = ({
  machine: { hostId, uuid, ownerUserId },
  mine,
  access,
  onAdopt
}: {
  machine: { hostId: string; uuid: string; ownerUserId: string | null }
  mine: boolean
  access: MachineWorkflowAccess
  onAdopt: () => void
}) => {
  const t = useTranslations('virtualMachines.machine')
  if (ownerUserId === null) {
    return (
      <Notice
        title={t('workflows.noOwner.title')}
        description={t('workflows.noOwner.description')}
        actions={
          <Button
            size='sm'
            variant='secondary'
            onClick={onAdopt}
          >
            {t('overview.adopt')}
          </Button>
        }
      />
    )
  }
  if (!mine) return <OtherOwnerNotice />
  return (
    <MachineWorkflowsSection
      endpoint={virtualMachineWorkflowRunsPath({ hostId, uuid })}
      canViewFullTrace={access.canViewFullTrace}
      stepTarget={access.canTrySteps ? { kind: 'virtual-machine', hostId, uuid } : undefined}
      launch={launch => (
        <RunMachineWorkflow
          {...launch}
          runOnMachine={runOnMachineAction}
          machine={{ kind: 'virtual-machine', hostId, uuid }}
        />
      )}
    />
  )
}
