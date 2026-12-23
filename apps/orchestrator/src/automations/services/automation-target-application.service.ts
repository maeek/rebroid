import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  WORKFLOW_TARGETS,
  type FoundTarget,
  type WorkflowTargetsPort,
} from '../../workflow-targets/contracts/workflow-targets.port';

/** Whether a request names the verified attachment of the machine, or none where there is none. */
export const matchesAttachment = (
  { attachment }: FoundTarget,
  requested: string | undefined,
) =>
  attachment
    ? Boolean(requested) && requested === attachment.id
    : requested === undefined;

/** Looks up the device that a request names by its id. */
@Injectable()
export class AutomationTargetApplicationService {
  constructor(
    @Inject(WORKFLOW_TARGETS)
    private readonly targets: WorkflowTargetsPort,
  ) {}

  async assertOwnerAccess(ownerUserId: string, id?: string | null) {
    if (!id) {
      throw new BadRequestException('targetDeviceId is required.');
    }
    const device = await this.targets
      .providerOf('device')
      .find?.({ kind: 'device', id }, ownerUserId);
    if (!device) throw new NotFoundException(`Device "${id}" was not found.`);
    return device;
  }

  async assertShortcutRuntime(
    ownerUserId: string,
    id: string,
    expectedKey: string,
  ) {
    await this.targets
      .providerOf('device')
      .assertSameRuntime?.({ kind: 'device', id }, ownerUserId, expectedKey);
  }
}
