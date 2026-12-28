import type { ConfigService } from '@nestjs/config';
import { orchestratorSecretHeader } from '@rebroid/core/access/headers';

const timeoutMs = 5_000;

/** Tells an internal web route what happened, for its audit log. Throws when web did not take it. */
export const reportToWeb = async (
  config: ConfigService,
  path: string,
  report: object,
) => {
  const response = await fetch(
    new URL(path, config.getOrThrow<string>('app.webInternalUrl')),
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        [orchestratorSecretHeader]:
          config.getOrThrow<string>('app.sharedSecret'),
      },
      body: JSON.stringify(report),
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(timeoutMs),
    },
  );
  await response.body?.cancel();
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
};
