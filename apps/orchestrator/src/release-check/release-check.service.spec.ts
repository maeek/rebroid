import { it, expect, beforeEach, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { readLatestRelease } from './read-latest-release';
import { ReleaseCheckService } from './release-check.service';

vi.mock('./read-latest-release', () => ({ readLatestRelease: vi.fn() }));

const read = vi.mocked(readLatestRelease);
const release = (version: string) => ({
  version,
  url: `https://github.com/maeek/rebroid/releases/tag/${version}`,
  publishedAt: null,
});
const serviceOf = (version: string) =>
  new ReleaseCheckService(
    new ConfigService({ app: { rebroidVersion: version } }),
  );

beforeEach(() => read.mockReset());

it('knows nothing before the first check', () => {
  expect(serviceOf('v1.0.0').state()).toEqual({
    currentVersion: 'v1.0.0',
    latest: null,
    updateAvailable: false,
    checkedAt: null,
    failed: false,
  });
});

it('keeps what it knew when a check fails, and fails the task', async () => {
  const service = serviceOf('v1.0.0');
  read.mockResolvedValueOnce(release('v1.1.0'));
  const { checkedAt } = await service.check();
  read.mockRejectedValueOnce(new Error('offline'));
  await expect(service.checkOnSchedule()).rejects.toThrow('GitHub did not say');
  expect(service.state()).toMatchObject({
    updateAvailable: true,
    checkedAt,
    failed: true,
  });
});
