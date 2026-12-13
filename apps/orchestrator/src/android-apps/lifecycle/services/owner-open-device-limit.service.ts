import {
  ConflictException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { orchestratorSecretHeader } from '@rebroid/core/access/headers';
import { errorBody } from '../../../common/errors/error-body';
import {
  parseRuntimeQuotaHeader,
  runtimeQuotaHeaders,
} from '@rebroid/core/android/runtime-quota';

export const OWNER_OPEN_DEVICE_LIMIT = Symbol('OWNER_OPEN_DEVICE_LIMIT');

/** Resolves an owner's open-device limit when the orchestrator starts a device on its own. */
export interface OwnerOpenDeviceLimitPort {
  /** The limit, or undefined when the owner has none. Throws when it cannot be resolved. */
  openDeviceLimit(ownerUserId: string | null): Promise<number | undefined>;
}

const unavailable = () =>
  new ServiceUnavailableException(
    errorBody(
      'upstream_error',
      "The owner's open-device limit could not be checked.",
      { retryable: true },
    ),
  );

/**
 * Asks web for the owner's limit, the way workflow startup gets it with its
 * authorization. A device without an owner has no limit.
 */
@Injectable()
export class OwnerOpenDeviceLimitService implements OwnerOpenDeviceLimitPort {
  constructor(private readonly config: ConfigService) {}

  async openDeviceLimit(ownerUserId: string | null) {
    if (ownerUserId === null) return undefined;
    const url = new URL(
      '/api/internal/owners/open-device-limit',
      this.config.getOrThrow<string>('app.webInternalUrl'),
    );
    url.searchParams.set('ownerUserId', ownerUserId);
    const response = await fetch(url, {
      headers: {
        [orchestratorSecretHeader]:
          this.config.getOrThrow<string>('app.sharedSecret'),
      },
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    }).catch(() => {
      throw unavailable();
    });
    await response.body?.cancel();
    if (response.status === 404)
      throw new ConflictException(
        errorBody('conflict', 'The owner of this device no longer exists.'),
      );
    if (!response.ok) throw unavailable();
    const header = response.headers.get(runtimeQuotaHeaders.maxOpenApps);
    if (header === 'unlimited') return undefined;
    const limit = parseRuntimeQuotaHeader(header ?? undefined);
    if (limit === null || limit === undefined) throw unavailable();
    return limit;
  }
}
