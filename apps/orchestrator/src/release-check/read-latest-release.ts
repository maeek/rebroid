import type { ReleaseCheck } from '@rebroid/core/contracts/release-check';
import { z } from 'zod';
import { readBoundedResponseBody } from '../common/bounded-response-body';
import { isStableRelease } from '../common/release-version';

export type LatestRelease = NonNullable<ReleaseCheck['latest']>;

/**
 * GitHub leaves drafts and pre-releases out here. The publish workflow makes a
 * release only after its images are pushed, so what is found can be pulled.
 */
const latestReleaseUrl =
  'https://api.github.com/repos/maeek/rebroid/releases/latest';
const releasePage = 'https://github.com/maeek/rebroid/releases/tag/';
const timeoutMs = 10_000;
const maxBytes = 1024 * 1024;

const answerSchema = z.object({
  tag_name: z.string().refine(isStableRelease),
  published_at: z.iso.datetime().nullable().catch(null),
});

/** Asks GitHub for the newest release. It sends nothing about this installation. */
export const readLatestRelease = async (
  signal: AbortSignal,
): Promise<LatestRelease> => {
  const response = await fetch(latestReleaseUrl, {
    headers: {
      accept: 'application/vnd.github+json',
      // GitHub refuses a request that names no client.
      'user-agent': 'rebroid',
    },
    signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`GitHub answered with status ${response.status}.`);
  }
  const body = await readBoundedResponseBody(response, maxBytes);
  const { tag_name: version, published_at: publishedAt } = answerSchema.parse(
    JSON.parse(body?.text ?? ''),
  );
  return { version, url: `${releasePage}${version}`, publishedAt };
};
