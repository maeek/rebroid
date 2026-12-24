import {
  BadGatewayException,
  ConflictException,
  HttpException,
  NotFoundException,
} from '@nestjs/common';
import type { WorkspaceProblem } from '@rebroid/core/contracts/container-workspaces';
import { isEngineUnavailable } from '../../common/errors/engine-unavailable';
import { errorBody } from '../../common/errors/error-body';
import {
  isOrchestratorErrorCode,
  statusErrorCode,
} from '../../common/errors/error-codes';
import { publicFailureMessage } from '../../common/errors/public-failure-message';
import {
  RequestRejectedError,
  requestRejectionToHttpException,
} from '../../common/errors/request-rejected.error';

export const workspaceNotFound = () =>
  new NotFoundException(
    errorBody('not_found', 'The container workspace does not exist.'),
  );

export const workspaceBusy = () =>
  new ConflictException(
    errorBody('conflict', 'The container workspace is being changed.', {
      retryable: true,
    }),
  );

export const workspaceNeedsFirewall = (cause?: unknown) =>
  new ConflictException(
    errorBody(
      'workspace_needs_firewall',
      'The firewall service is not available, so the workspace could reach the local network.',
    ),
    { cause },
  );

/** Why a workspace that ran was stopped. */
export const firewallTurnedOff: WorkspaceProblem = {
  code: 'workspace_needs_firewall',
  message:
    'The firewall was turned off, so the workspace could reach the local network.',
};

export const workspaceNetworkUnavailable = () =>
  new ConflictException(
    errorBody(
      'workspace_network_unavailable',
      'No free address range is left for the network of the workspace.',
    ),
  );

export const workspaceImageUnavailable = (cause: unknown) =>
  new BadGatewayException(
    errorBody('upstream_error', 'The image could not be downloaded.'),
    { cause },
  );

const codeOf = (error: HttpException) => {
  const body = error.getResponse();
  const code = typeof body === 'object' && 'code' in body ? body.code : null;
  return isOrchestratorErrorCode(code)
    ? code
    : statusErrorCode(error.getStatus());
};

/** What the console may show of a change that failed after its request was answered. */
export const problemOf = (error: unknown): WorkspaceProblem => {
  if (isEngineUnavailable(error))
    return {
      code: 'container_engine_unavailable',
      message: 'The container engine is unavailable.',
    };
  const known =
    error instanceof RequestRejectedError
      ? requestRejectionToHttpException(error)
      : error;
  return {
    code: known instanceof HttpException ? codeOf(known) : 'internal',
    message: publicFailureMessage(error),
  };
};
