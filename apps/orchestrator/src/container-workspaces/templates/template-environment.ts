import { ServiceUnavailableException } from '@nestjs/common';
import type { WorkspaceTemplateSettings } from '@rebroid/core/contracts/container-workspaces';
import { errorBody } from '../../common/errors/error-body';
import {
  openSecret,
  sealedSecretSchema,
  sealSecret,
} from '../../database/secret-envelope';
import { workflowEncryptionKeys } from '../../database/workflow-keyring';

const context = (templateId: string) => [
  'container-workspace-template',
  templateId,
  'environment',
];

/**
 * The environment variables as the template keeps them: names and values sealed with the orchestrator keyring, or
 * null when there are none, which needs no keyring. A 503 without one, so that no plain value is stored.
 */
export const sealEnvironment = (
  templateId: string,
  environment: WorkspaceTemplateSettings['environment'],
): string | null => {
  if (environment.length === 0) return null;
  if (!workflowEncryptionKeys())
    throw new ServiceUnavailableException(
      errorBody(
        'workspace_key_unavailable',
        'The encryption keyring is unavailable, so environment variables cannot be stored.',
      ),
    );
  return JSON.stringify(
    sealSecret(context(templateId), JSON.stringify(environment)),
  );
};

/** The variables in plain form, not yet checked. Null when the keyring is missing or does not open them. */
export const openEnvironment = (
  templateId: string,
  sealed: string | null,
): unknown => {
  if (sealed === null) return [];
  try {
    const envelope = sealedSecretSchema.parse(JSON.parse(sealed));
    return JSON.parse(openSecret(context(templateId), envelope));
  } catch {
    return null;
  }
};
