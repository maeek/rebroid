import type { PlatformContainer, RelatedContainer } from '../docker.types';

export const relatedContainerFrom = (
  container: PlatformContainer,
): RelatedContainer => {
  const { kind: _, ...related } = container;
  return related;
};
