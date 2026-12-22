import { ConflictException, Injectable } from '@nestjs/common';
import type {
  WorkflowTarget,
  WorkflowTargetProvider,
  WorkflowTargetsPort,
} from './contracts/workflow-targets.port';

/** The kinds of target that workflows can run on. */
@Injectable()
export class WorkflowTargets implements WorkflowTargetsPort {
  private readonly providers = new Map<string, WorkflowTargetProvider>();

  register(provider: WorkflowTargetProvider) {
    if (this.providers.has(provider.kind))
      throw new Error(
        `Workflow target "${provider.kind}" is already registered.`,
      );
    this.providers.set(provider.kind, provider);
  }

  providerOf(kind: WorkflowTarget['kind']) {
    const provider = this.providers.get(kind);
    if (!provider)
      throw new ConflictException(`Workflows cannot run on a "${kind}".`);
    return provider;
  }
}
