/** What the engine says of an image it has. */
interface LocalImage {
  Config?: {
    Env?: string[] | null;
    Labels?: Record<string, string> | null;
  } | null;
  RepoDigests?: string[] | null;
}

/**
 * The Selkies version of an image, from a variable, a label or a build step
 * that names a release, or null when nothing does. `check-workspace-images.mjs`
 * reads the images of the catalog the same way.
 */
export const selkiesVersionOf = (
  { Config }: LocalImage,
  history: readonly string[],
): string | null => {
  const texts = [
    ...(Config?.Env ?? []),
    ...Object.entries(Config?.Labels ?? {}).map(
      ([name, value]) => `${name}=${value}`,
    ),
    ...history,
  ];
  for (const text of texts) {
    const [, version] =
      /selkies[^\s=]*[=/-]v?(\d+\.\d+\.\d+)\b/i.exec(text) ?? [];
    if (version) return version;
  }
  return null;
};

/** `docker.io/library/debian:13` and `debian@sha256:…` are both `debian`. */
export const repositoryOf = (reference: string) =>
  reference
    .replace(/@.*$/, "")
    .replace(/:[^/]*$/, "")
    .replace(/^(?:index\.)?docker\.io\//, "")
    .replace(/^library\//, "");

/** The registry's digest of the image, or null for one that was only built here. */
export const digestOf = (
  { RepoDigests }: LocalImage,
  reference: string,
): string | null => {
  const named =
    RepoDigests?.find(
      (entry) => repositoryOf(entry) === repositoryOf(reference),
    ) ?? reference;
  return /@(sha256:[a-f0-9]{64})$/.exec(named)?.[1] ?? null;
};
