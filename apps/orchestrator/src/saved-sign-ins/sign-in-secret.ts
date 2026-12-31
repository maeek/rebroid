import type { SignInSecret } from '@rebroid/core/contracts/saved-sign-ins';
import { z } from 'zod';
import {
  openSecret,
  sealedSecretSchema,
  sealSecret,
} from '../database/secret-envelope';
import { workflowEncryptionKeys } from '../database/workflow-keyring';
import type { OpenedSignIn } from './contracts/saved-sign-ins.port';
import { signInKeyringUnavailable } from './saved-sign-in-errors';

const context = (signInId: string) => ['saved-sign-in', signInId, 'secret'];

const storedSchema = z.object({
  password: z.string().optional(),
  privateKey: z.string().optional(),
  certificate: z.string().optional(),
  passphrase: z.string().optional(),
});
type PlainSecret = z.output<typeof storedSchema>;

const plainOf = (secret: SignInSecret): PlainSecret | null => {
  switch (secret.type) {
    case 'none':
      return null;
    case 'password':
      return { password: secret.password };
    case 'key':
      return {
        privateKey: secret.privateKey,
        certificate: secret.certificate,
        passphrase: secret.passphrase || undefined,
      };
  }
};

/** The secret as the database keeps it, or null without one, which needs no keyring. A 503 without the keyring, so that no plain value is stored. */
export const sealSignInSecret = (
  signInId: string,
  secret: SignInSecret,
): string | null => {
  const plain = plainOf(secret);
  if (!plain) return null;
  if (!workflowEncryptionKeys()) throw signInKeyringUnavailable();
  return JSON.stringify(sealSecret(context(signInId), JSON.stringify(plain)));
};

/** Null when the keyring is missing or does not open it. */
export const openSignInSecret = (
  signInId: string,
  sealed: string | null,
): Omit<OpenedSignIn, 'domain' | 'username'> | null => {
  if (sealed === null) return {};
  try {
    const envelope = sealedSecretSchema.parse(JSON.parse(sealed));
    return storedSchema.parse(
      JSON.parse(openSecret(context(signInId), envelope)),
    );
  } catch {
    return null;
  }
};
