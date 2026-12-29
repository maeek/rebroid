import { EngineError } from '../contracts/engine-error';
import { taggedReference } from '../contracts/image-reference';

const manifestTypes = [
  'application/vnd.oci.image.index.v1+json',
  'application/vnd.docker.distribution.manifest.list.v2+json',
  'application/vnd.oci.image.manifest.v1+json',
  'application/vnd.docker.distribution.manifest.v2+json',
].join(', ');
const digestPattern = /^sha256:[0-9a-f]{64}$/;
/** What a registry says before its first answer that is long enough for a token. */
const maxTokenAnswer = 64 * 1024;

type Fetch = typeof fetch;

const refused = () =>
  new EngineError(
    'not-found',
    'The registry does not have this image, or it did not allow access to it.',
  );

/** The first part of a name is a server only when it looks like one, as for the engine. */
const placeOf = (reference: string) => {
  const tagged = taggedReference(reference);
  const colon = tagged.lastIndexOf(':');
  const [first, ...rest] = tagged.slice(0, colon).split('/');
  const hasServer =
    rest.length > 0 && (/[.:]/.test(first) || first === 'localhost');
  const server = hasServer ? first : 'docker.io';
  const path = hasServer ? rest : [first, ...rest];
  const isHub = /^(?:index\.)?docker\.io$/.test(server);
  return {
    origin: `https://${isHub ? 'registry-1.docker.io' : server}`,
    repository: (isHub && path.length === 1 ? ['library', ...path] : path).join(
      '/',
    ),
    tag: tagged.slice(colon + 1),
  };
};

/** The values of `Bearer realm="…",service="…"`. */
const challengeOf = (header: string | null) =>
  /^bearer\s/i.test(header ?? '')
    ? Object.fromEntries(
        Array.from(
          (header ?? '').matchAll(/([a-z]+)="([^"]*)"/gi),
          ([, key, value]) => [key.toLowerCase(), value] as const,
        ),
      )
    : null;

/** Everybody gets such a token for a public image. */
const anonymousToken = async (
  header: string | null,
  repository: string,
  request: Fetch,
  signal?: AbortSignal,
) => {
  const challenge = challengeOf(header);
  const url = URL.parse(challenge?.realm ?? '');
  if (!challenge || url?.protocol !== 'https:') throw refused();
  if (challenge.service) url.searchParams.set('service', challenge.service);
  url.searchParams.set('scope', `repository:${repository}:pull`);
  const response = await request(url, { signal });
  const text = response.ok ? await response.text() : '';
  if (!text || text.length > maxTokenAnswer) throw refused();
  const { token, access_token: accessToken } = JSON.parse(text) as Record<
    string,
    unknown
  >;
  const found = token ?? accessToken;
  if (typeof found !== 'string') throw refused();
  return found;
};

/**
 * What a name stands for in its registry now, asked without the engine. It has
 * no sign-in, so it knows only public images, and it downloads nothing.
 */
export const readRegistryDigest = async (
  reference: string,
  { signal, request = fetch }: { signal?: AbortSignal; request?: Fetch } = {},
): Promise<string> => {
  const pinned = /@(sha256:[0-9a-f]{64})$/.exec(reference)?.[1];
  if (pinned) return pinned;
  const { origin, repository, tag } = placeOf(reference);
  const ask = (authorization?: string) =>
    request(`${origin}/v2/${repository}/manifests/${tag}`, {
      method: 'HEAD',
      signal,
      headers: {
        accept: manifestTypes,
        ...(authorization && { authorization }),
      },
    });
  let response = await ask();
  if (response.status === 401)
    response = await ask(
      `Bearer ${await anonymousToken(
        response.headers.get('www-authenticate'),
        repository,
        request,
        signal,
      )}`,
    );
  const digest = response.headers.get('docker-content-digest') ?? '';
  if (!response.ok || !digestPattern.test(digest)) throw refused();
  return digest;
};
