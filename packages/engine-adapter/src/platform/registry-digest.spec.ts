import { describe, it, expect } from 'vitest';
import { readRegistryDigest } from './registry-digest';

const digest = `sha256:${'a'.repeat(64)}`;

/** Answers in order, and records what was asked. */
const registryOf = (...answers: Response[]) => {
  const asked: { url: string; authorization: string | null }[] = [];
  const request: typeof fetch = (url, init) => {
    asked.push({
      url: url instanceof Request ? url.url : url.toString(),
      authorization: new Headers(init?.headers).get('authorization'),
    });
    return Promise.resolve(answers.shift() ?? new Response(null));
  };
  return { asked, request };
};
const found = () =>
  new Response(null, { headers: { 'docker-content-digest': digest } });
const challenge = (realm: string) =>
  new Response(null, {
    status: 401,
    headers: { 'www-authenticate': `Bearer realm="${realm}",service="hub"` },
  });

describe(readRegistryDigest.name, () => {
  it.each([
    ['node', 'https://registry-1.docker.io/v2/library/node/manifests/latest'],
    [
      'docker.io/library/node:26-alpine',
      'https://registry-1.docker.io/v2/library/node/manifests/26-alpine',
    ],
    [
      'portainer/agent:2',
      'https://registry-1.docker.io/v2/portainer/agent/manifests/2',
    ],
    [
      'registry.example:5000/team/app:1',
      'https://registry.example:5000/v2/team/app/manifests/1',
    ],
  ])('asks the registry of %s', async (reference, url) => {
    const { asked, request } = registryOf(found());
    await expect(readRegistryDigest(reference, { request })).resolves.toBe(
      digest,
    );
    expect(asked).toEqual([{ url, authorization: null }]);
  });

  it('does not ask about a name that says its digest', async () => {
    const { asked, request } = registryOf();
    await expect(
      readRegistryDigest(`node@${digest}`, { request }),
    ).resolves.toBe(digest);
    expect(asked).toEqual([]);
  });

  it('gets the token that everybody may have', async () => {
    const { asked, request } = registryOf(
      challenge('https://auth.example/token'),
      Response.json({ token: 'open' }),
      found(),
    );
    await expect(readRegistryDigest('node:26', { request })).resolves.toBe(
      digest,
    );
    expect(asked[1].url).toBe(
      'https://auth.example/token?service=hub&scope=repository%3Alibrary%2Fnode%3Apull',
    );
    expect(asked[2].authorization).toBe('Bearer open');
  });

  it.each([
    ['asks for a sign-in', [challenge('https://a.example'), found()]],
    ['sends to an address without HTTPS', [challenge('http://10.0.0.1/')]],
    ['does not know it', [new Response(null, { status: 404 })]],
    ['says no digest', [new Response(null)]],
  ])('fails when the registry %s', async (_case, answers) => {
    const { request } = registryOf(...answers);
    await expect(
      readRegistryDigest('private/app:1', { request }),
    ).rejects.toMatchObject({ kind: 'not-found' });
  });
});
