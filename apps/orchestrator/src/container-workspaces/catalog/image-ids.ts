/** An image of an added registry has the id of the registry in front. */
const separator = ':';

export const registryImageId = (registryId: string, imageId: string) =>
  `${registryId}${separator}${imageId}`;

/** The id of the added registry that an image comes from, or null for one of the release. */
export const registryIdOf = (id: string) => {
  const end = id.indexOf(separator);
  return end < 0 ? null : id.slice(0, end);
};

/** The id within its registry, which is also what is left of the name of an image that is gone. */
export const bareImageId = (id: string) => id.slice(id.indexOf(separator) + 1);
