import { schemaOf, type WireError } from '@rebroid/agent-protocol';
import { z } from 'zod';
import {
  LibvirtAdapterError,
  type LibvirtErrorKind,
  type LibvirtErrorReason,
} from '../contracts/libvirt-error';
import {
  type MachineTuningInputCode,
  MachineTuningInputError,
} from '../contracts/libvirt-machine-tuning';

const MAX_MESSAGE_LENGTH = 300;

/** An agent's message as one line that is safe to log and show. */
export const oneLine = (message: string): string =>
  message
    .replace(/[\p{Cc}\u2028\u2029]+/gu, ' ')
    .trim()
    .slice(0, MAX_MESSAGE_LENGTH);

const kind = schemaOf<LibvirtErrorKind>()(
  z.enum([
    'NotFound',
    'InvalidState',
    'Unsupported',
    'ConnectionLost',
    'Timeout',
    'Denied',
    'HostUnavailable',
    'Failed',
  ]),
);

const reason = schemaOf<LibvirtErrorReason>()(
  z.enum([
    'host_busy',
    'console_auth_unsupported',
    'console_forwarding_refused',
    'guest_address_unknown',
    'guest_rdp_unreachable',
    'guest_unreachable',
    'agent_outdated',
    'insufficient_space',
    'volume_exists',
    'machine_exists',
    'machine_running',
    'media_locked',
    'disk_image_unsafe',
    'import_unreadable',
    'import_foreign',
    'import_refused',
  ]),
);

const tuningCode = schemaOf<MachineTuningInputCode>()(
  z.enum([
    'cpus_out_of_range',
    'value_out_of_range',
    'unknown_device',
    'empty_change',
    'unsupported_action',
  ]),
);

const libvirtFailure = z.object({
  type: z.literal('libvirt'),
  kind: kind.catch('Failed'),
  message: z.string(),
  reason: reason.nullish().catch(null),
});

const tuningInputFailure = z.object({
  type: z.literal('tuning-input'),
  code: tuningCode,
  field: z.string(),
  message: z.string(),
});

/** What an adapter's failure looks like between an agent and Rebroid. Raw causes stay on the host. */
export const encodeLibvirtError = (error: unknown): WireError => {
  if (error instanceof MachineTuningInputError) {
    const { code, field, message } = error;
    return { type: 'tuning-input', code, field, message };
  }
  const known =
    error instanceof LibvirtAdapterError
      ? error
      : new LibvirtAdapterError('Failed');
  return {
    type: 'libvirt',
    kind: known.kind,
    message: known.message,
    reason: known.reason ?? null,
  };
};

/** The adapter's own error for a failure an agent reported. */
export const decodeLibvirtError = (
  wire: unknown,
): LibvirtAdapterError | MachineTuningInputError => {
  const tuning = tuningInputFailure.safeParse(wire);
  if (tuning.success) {
    const { code, field, message } = tuning.data;
    return new MachineTuningInputError(code, oneLine(field), oneLine(message));
  }
  const libvirt = libvirtFailure.safeParse(wire);
  if (!libvirt.success) return new LibvirtAdapterError('Failed');
  return new LibvirtAdapterError(
    libvirt.data.kind,
    oneLine(libvirt.data.message) || undefined,
    libvirt.data.reason ?? undefined,
  );
};
