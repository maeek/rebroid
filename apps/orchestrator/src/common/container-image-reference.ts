/**
 * Prefixes an image reference with the configured registry unless it already names one.
 * Like Docker, only a first path segment followed by `/` can be a registry host, and it
 * must be `localhost` or contain a `.` or `:`.
 */
export const resolveContainerImage = (
  image: string,
  registry: string | null,
) => {
  const trimmedImage = image.trim();
  const trimmedRegistry = registry?.trim().replace(/\/+$/, '');
  if (!trimmedRegistry) {
    return trimmedImage;
  }

  const slash = trimmedImage.indexOf('/');
  const firstSegment = slash === -1 ? '' : trimmedImage.slice(0, slash);
  const hasExplicitRegistry =
    firstSegment === 'localhost' ||
    firstSegment.includes('.') ||
    firstSegment.includes(':');

  return hasExplicitRegistry
    ? trimmedImage
    : `${trimmedRegistry}/${trimmedImage}`;
};
