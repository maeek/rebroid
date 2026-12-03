import { ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

export interface ApiRunGrant {
  apiTokenId: string;
  deliveryKey?: string;
  requestDigest?: string;
}

export class PriorApiRun extends Error {
  constructor(readonly runId: string) {
    super('The request already started a workflow run.');
  }
}

export async function assertNewApiRun(
  manager: EntityManager,
  owner: string,
  grant: ApiRunGrant,
) {
  const now = Date.now();
  await manager.query('DELETE FROM api_run_receipts WHERE expiresAt <= ?', [
    now,
  ]);
  const prior = await readApiRunReceipt(manager, owner, grant, now);
  if (prior) throw new PriorApiRun(prior);
}

export async function readApiRunReceipt(
  manager: EntityManager,
  owner: string,
  grant: ApiRunGrant,
  now = Date.now(),
) {
  const [prior] = await manager.query<
    { runId: string; requestDigest: string }[]
  >(
    'SELECT runId, requestDigest FROM api_run_receipts WHERE owner = ? AND tokenId = ? AND deliveryKey = ? AND expiresAt > ?',
    [owner, grant.apiTokenId, grant.deliveryKey, now],
  );
  if (!prior) return;
  if (prior.requestDigest !== grant.requestDigest)
    throw new ConflictException(
      'This idempotency key belongs to a different request.',
    );
  return prior.runId;
}

export async function recordApiRun(
  manager: EntityManager,
  owner: string,
  grant: ApiRunGrant,
  runId: string,
) {
  await manager.query(
    'INSERT INTO api_run_receipts(owner,tokenId,deliveryKey,requestDigest,runId,expiresAt) VALUES (?,?,?,?,?,?)',
    [
      owner,
      grant.apiTokenId,
      grant.deliveryKey,
      grant.requestDigest,
      runId,
      Date.now() + 86_400_000,
    ],
  );
}
