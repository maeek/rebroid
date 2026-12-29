import { ServiceUnavailableException } from '@nestjs/common';
import {
  saveAlertDestinationSchema,
  type AlertTarget,
} from '@rebroid/core/contracts/alerts';
import { errorBody } from '../../common/errors/error-body';
import {
  openSecret,
  sealedSecretSchema,
  sealSecret,
} from '../../database/secret-envelope';
import { workflowEncryptionKeys } from '../../database/workflow-keyring';

const context = (destinationId: string) => [
  'alert-destination',
  destinationId,
  'target',
];

const targetSchema = saveAlertDestinationSchema.shape.target.unwrap();

/** The address as the database keeps it. A 503 without the keyring, so that no plain value is stored. */
export const sealTarget = (
  destinationId: string,
  target: AlertTarget,
): string => {
  if (!workflowEncryptionKeys())
    throw new ServiceUnavailableException(
      errorBody(
        'alert_key_unavailable',
        'The encryption keyring is unavailable, so the address cannot be stored.',
      ),
    );
  return JSON.stringify(
    sealSecret(context(destinationId), JSON.stringify(target)),
  );
};

/** Null when the keyring is missing or does not open it. */
export const openTarget = (
  destinationId: string,
  sealed: string,
): AlertTarget | null => {
  try {
    const envelope = sealedSecretSchema.parse(JSON.parse(sealed));
    return targetSchema.parse(
      JSON.parse(openSecret(context(destinationId), envelope)),
    );
  } catch {
    return null;
  }
};

const telegramServer = 'https://api.telegram.org';

/** Where a message for the target is posted. */
export const addressOf = (target: AlertTarget): URL => {
  switch (target.type) {
    case 'ntfy':
      return new URL(target.server);
    case 'telegram':
      return new URL(`/bot${target.botToken}/sendMessage`, telegramServer);
    case 'discord':
    case 'slack':
    case 'webhook':
      return new URL(target.url);
  }
};
