import {
  BadGatewayException,
  ConflictException,
  HttpException,
  NotFoundException,
  ServiceUnavailableException,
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

export const workspaceHomeNotDeleted = () =>
  new BadGatewayException(
    errorBody('upstream_error', 'The saved files could not be deleted.'),
  );

export const workspaceNeedsFirewall = (cause?: unknown) =>
  new ConflictException(
    errorBody(
      'workspace_needs_firewall',
      'The firewall service is not available, so nothing would limit what the workspace connects to.',
    ),
    { cause },
  );

/** `message` says what an administrator can do about it. */
export const workspaceAgentUnavailable = (
  message = 'The agent of the server is not connected.',
  cause?: unknown,
) =>
  new ServiceUnavailableException(
    errorBody('workspace_agent_unavailable', message, { retryable: true }),
    { cause },
  );

export const workspaceAgentEngineUnavailable = (cause?: unknown) =>
  new ServiceUnavailableException(
    errorBody(
      'container_engine_unavailable',
      'The container engine of the server is unavailable.',
      { retryable: true },
    ),
    { cause },
  );

export const workspaceAgentFailed = (cause?: unknown) =>
  new BadGatewayException(
    errorBody('upstream_error', 'The agent of the server could not do it.'),
    { cause },
  );

/** The saved files were there, so the workspace starts nowhere else. */
export const workspaceServerRemoved = () =>
  new ConflictException(
    errorBody(
      'workspace_server_removed',
      'The server that has the saved files was removed from Rebroid.',
    ),
  );

/** Why a workspace that ran was stopped. */
export const firewallTurnedOff: WorkspaceProblem = {
  code: 'workspace_needs_firewall',
  message:
    'The firewall was turned off, so nothing would limit what the workspace connects to.',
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

export const workspaceImageUnsupported = (found: string, supported: string) =>
  new ConflictException(
    errorBody(
      'workspace_image_unsupported',
      `The image has Selkies ${found}, and this release of Rebroid shows screens of Selkies ${supported}.`,
    ),
  );

export const workspaceTemplateUnavailable = (
  message = 'The template of the workspace is not offered to this account.',
) =>
  new ConflictException(errorBody('workspace_template_unavailable', message));

/** The deployment, or the release, no longer has what the template asks for. */
export const workspaceTemplateUnfit = (
  message = 'This deployment cannot give a container what the template asks for. An administrator can change the template.',
) => new ConflictException(errorBody('workspace_template_unfit', message));

/**
 * Why a workspace that runs has no internet, until its gateway connects.
 */
export const gatewayDown: WorkspaceProblem = {
  code: 'egress_gateway_down',
  message:
    'The egress gateway is not connected, so the container has no internet.',
};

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
