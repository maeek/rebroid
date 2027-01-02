import {
  ConflictException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  accountGroupsHeader,
  orchestratorSecretHeader,
} from '@rebroid/core/access/headers';
import { type OwnerOpenDeviceLimitPort } from './contracts/owner-open-device-limit.port';
import { readGroupIds } from '../common/caller-headers';
import { errorBody } from '../common/errors/error-body';
import {
  parseRuntimeQuotaHeader,
  runtimeQuotaHeaders,
} from '@rebroid/core/machines/runtime-quota';

const unavailable = () =>
  new ServiceUnavailableException(
    errorBody(
      'upstream_error',
      "The owner's open-device limit could not be checked.",
      { retryable: true },
    ),
  );

/**
 * Asks web for the owner's limit and groups, the way workflow startup gets it with its
 * authorization. A device without an owner has no limit.
 */
@Injectable()
export class OwnerOpenDeviceLimitService implements OwnerOpenDeviceLimitPort {
  constructor(private readonly config: ConfigService) {}

  async openDeviceLimit(ownerUserId: string | null) {
    if (ownerUserId === null) return undefined;
    const headers = await this.ask(ownerUserId);
    const header = headers.get(runtimeQuotaHeaders.maxOpenApps);
    if (header === 'unlimited') return undefined;
    const limit = parseRuntimeQuotaHeader(header ?? undefined);
    if (limit === null || limit === undefined) throw unavailable();
    return limit;
  }

  async groupsOf(ownerUserId: string) {
    const headers = await this.ask(ownerUserId);
    return readGroupIds(headers.get(accountGroupsHeader));
  }

  private async ask(ownerUserId: string) {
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
    return response.headers;
  }
}
