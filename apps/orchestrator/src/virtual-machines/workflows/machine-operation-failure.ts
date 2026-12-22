import { HttpException } from '@nestjs/common';
import {
  LibvirtAdapterError,
  mayHaveRun,
} from '@rebroid/libvirt-adapter/contracts';
import { TargetOperationError } from '../../workflow-targets/contracts/machine-ports';

/**
 * What a workflow step says about a failure of libvirt. Rebroid's own refusals
 * and errors that are already meant for a step pass through.
 * `sent`: the change was handed to the host, so an answer that is missing
 * leaves open whether it ran. A host that is gone by then says as little.
 */
export const machineOperationFailure = (
  subject: string,
  error: unknown,
  sent: boolean,
): unknown => {
  if (error instanceof HttpException || error instanceof TargetOperationError)
    return error;
  const libvirt = error instanceof LibvirtAdapterError ? error : undefined;
  if (sent && (mayHaveRun(error) || libvirt?.kind === 'HostUnavailable'))
    return new TargetOperationError(
      `${subject} may have run: the answer of the host was lost. Rebroid does not repeat it.`,
      'uncertain',
      { cause: error },
    );
  if (!libvirt) return error;
  if (libvirt.kind === 'NotFound')
    return new TargetOperationError(
      `${subject} failed: the virtual machine was not found on its host.`,
      'not_found',
      { cause: error },
    );
  const reason =
    libvirt.kind === 'InvalidState' && !libvirt.reason
      ? 'the virtual machine is not in a state that allows it.'
      : libvirt.message;
  return new TargetOperationError(
    `${subject} failed: ${reason}`,
    libvirt.kind === 'Unsupported' ? 'unsupported' : 'failed',
    { cause: error },
  );
};
