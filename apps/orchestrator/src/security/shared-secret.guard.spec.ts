import { describe, it, expect, vi } from 'vitest';
import { UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { timingSafeEqual } from 'node:crypto';
import { SharedSecretGuard, secretHeaderName } from './shared-secret.guard';

vi.mock('node:crypto', async () => {
  const actual =
    await vi.importActual<typeof import('node:crypto')>('node:crypto');
  return { ...actual, timingSafeEqual: vi.fn(actual.timingSafeEqual) };
});

const requestTo = (
  url: string,
  headers: Record<string, string | string[] | undefined> = {},
) =>
  ({
    switchToHttp: () => ({ getRequest: () => ({ url, headers }) }),
  }) as unknown as ExecutionContext;

const guardWith = (sharedSecret?: string) =>
  new SharedSecretGuard(new ConfigService({ app: { sharedSecret } }));

describe('SharedSecretGuard', () => {
  const secret = 'correct-horse-battery-staple';
  const guard = guardWith(secret);

  it('admits a request that presents the configured secret', () => {
    expect(
      guard.canActivate(
        requestTo('/api/v1/devices', { [secretHeaderName]: secret }),
      ),
    ).toBe(true);
  });

  it.each([
    ['missing', undefined],
    ['empty', ''],
    ['wrong with the same length', secret.replace(/^c/, 'C')],
    ['a prefix', secret.slice(0, -1)],
    ['longer', `${secret}x`],
    ['the secret with padding', ` ${secret}`],
  ])('rejects a %s secret', (_label, provided) => {
    expect(() =>
      guard.canActivate(
        requestTo('/api/v1/devices', { [secretHeaderName]: provided }),
      ),
    ).toThrow(UnauthorizedException);
  });

  it('uses only the first value of a repeated header', () => {
    expect(
      guard.canActivate(
        requestTo('/api/v1/devices', { [secretHeaderName]: [secret, 'x'] }),
      ),
    ).toBe(true);
    expect(() =>
      guard.canActivate(
        requestTo('/api/v1/devices', { [secretHeaderName]: ['x', secret] }),
      ),
    ).toThrow(UnauthorizedException);
  });

  it('compares equal-length secrets in constant time', () => {
    const compare = vi.mocked(timingSafeEqual);
    compare.mockClear();
    expect(() =>
      guard.canActivate(
        requestTo('/api/v1/devices', {
          [secretHeaderName]: secret.replace(/e$/, 'E'),
        }),
      ),
    ).toThrow(UnauthorizedException);
    expect(compare).toHaveBeenCalledTimes(1);
  });

  it('keeps only the exact liveness path public', () => {
    expect(guard.canActivate(requestTo('/health/live'))).toBe(true);
    for (const url of [
      '/health/ready',
      '/health/live?probe=1',
      '/health/live/',
      '/api/v1/health/live',
      '/HEALTH/LIVE',
    ]) {
      expect(() => guard.canActivate(requestTo(url))).toThrow(
        UnauthorizedException,
      );
    }
  });

  it('rejects every request, liveness included, when no secret is configured', () => {
    const unconfigured = guardWith(undefined);
    for (const [url, provided] of [
      ['/api/v1/devices', ''],
      ['/api/v1/devices', 'anything'],
      ['/health/live', undefined],
    ] as const) {
      expect(() =>
        unconfigured.canActivate(
          requestTo(url, { [secretHeaderName]: provided }),
        ),
      ).toThrow('ORCHESTRATOR_SHARED_SECRET is not configured.');
    }
  });
});
